"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { scope } from "@/lib/scope";
import { fail, parseForm, zReq } from "@/lib/form";
import { checkPasswordPolicy, generateInitialPasswordFor, hashPassword } from "@/lib/security/password";
import { destroyUserSessions } from "@/lib/authn/sessions";
import { resetMfa } from "@/lib/authn/login";
import { DEMO_MODE_SECURITY_MSG, demoMode } from "@/lib/security/config";
import { PermissionError } from "@/lib/scope";
import type { ActionResult } from "@/components/ui";

/** 代理商帳號管理：ADMIN / MANAGER / 該代理商的負責業務（以 scope.distributor 判斷） */
async function loadDist(distributorId: string) {
  const s = await requireSession();
  const d = await prisma.distributor.findFirst({ where: { AND: [{ id: String(distributorId).slice(0, 40) }, scope.distributor(s)] }, select: { id: true, region: true, name: true } });
  if (!d) throw new PermissionError("找不到資料或無權存取");
  return { s, d };
}
async function loadPartnerUser(userId: string) {
  const s = await requireSession();
  const u = await prisma.user.findFirst({
    where: { id: String(userId).slice(0, 40), role: "DISTRIBUTOR", distributor: scope.distributor(s) },
    select: { id: true, username: true, name: true, email: true, role: true, distributorId: true, distributor: { select: { portalSlug: true } } },
  });
  if (!u) throw new PermissionError("找不到資料或無權存取");
  return { s, u };
}

const createSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,39}$/, "帳號需為 3–40 碼小寫英數字、. _ -"),
  name: zReq("姓名", 60),
  email: z.string().trim().toLowerCase().min(1, "請輸入 Email").max(120).email("Email 格式不正確"),
  password: z.string({ error: "請輸入初始密碼" }).max(100),
});

export async function createPartnerUser(distributorId: string, fd: FormData): Promise<ActionResult> {
  try {
    const { s, d } = await loadDist(distributorId);
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const v = parseForm(createSchema, fd);
    const bad = checkPasswordPolicy(v.password, { role: "DISTRIBUTOR", username: v.username });
    if (bad) throw new Error(bad);
    if (await prisma.user.findFirst({ where: { OR: [{ username: v.username }, { email: v.email }] }, select: { id: true } })) throw new Error("帳號或 Email 已被使用");
    const u = await prisma.user.create({
      data: { username: v.username, email: v.email, name: v.name, role: "DISTRIBUTOR", region: d.region as "TW" | "CN", distributorId: d.id, passwordHash: await hashPassword(v.password), mustChangePassword: true },
      select: { id: true },
    });
    await logAudit(s.userId, "CREATE", "User", u.id, { role: "DISTRIBUTOR", username: v.username, distributorId: d.id }, d.id);
    revalidatePath(`/distributors/${d.id}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function setPartnerUserActive(userId: string, active: boolean): Promise<ActionResult> {
  try {
    const { s, u } = await loadPartnerUser(userId);
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const isActive = active === true;
    await prisma.user.update({ where: { id: u.id }, data: { isActive } });
    if (!isActive) await destroyUserSessions(u.id); // 停用立即失效
    await logAudit(s.userId, "UPDATE", "User", u.id, { isActive }, u.distributorId);
    revalidatePath(`/distributors/${u.distributorId}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function resetPartnerMfa(userId: string): Promise<ActionResult> {
  try {
    const { s, u } = await loadPartnerUser(userId);
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    await resetMfa(u.id, s.userId);
    revalidatePath(`/distributors/${u.distributorId}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function resetPartnerPassword(userId: string, fd: FormData): Promise<ActionResult> {
  try {
    const { s, u } = await loadPartnerUser(userId);
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const { password } = parseForm(z.object({ password: z.string({ error: "請輸入新密碼" }).max(100) }), fd);
    const bad = checkPasswordPolicy(password, { role: "DISTRIBUTOR", username: u.username });
    if (bad) throw new Error(bad);
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(password), mustChangePassword: true, failedLogins: 0, lockedUntil: null } });
    await destroyUserSessions(u.id);
    await logAudit(s.userId, "UPDATE", "User", u.id, { field: "password_reset" }, u.distributorId);
    revalidatePath(`/distributors/${u.distributorId}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

export type PartnerOneTimePasswordResult =
  | { ok: true; password: string; username: string; name: string; portalSlug: string | null }
  | { ok: false; error: string };

/** 產生代理商帳號隨機一次性密碼：mustChangePassword=true、解除鎖定、踢出 session（密碼只回傳這一次） */
export async function issuePartnerOneTimePassword(userId: string): Promise<PartnerOneTimePasswordResult> {
  try {
    const { s, u } = await loadPartnerUser(userId);
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const password = generateInitialPasswordFor({ role: "DISTRIBUTOR", username: u.username });
    await prisma.user.update({
      where: { id: u.id },
      data: { passwordHash: await hashPassword(password), mustChangePassword: true, failedLogins: 0, lockedUntil: null },
    });
    await destroyUserSessions(u.id);
    await logAudit(s.userId, "UPDATE", "User", u.id, { field: "one_time_password" }, u.distributorId);
    revalidatePath(`/distributors/${u.distributorId}`);
    return { ok: true, password, username: u.username ?? "", name: u.name, portalSlug: u.distributor?.portalSlug ?? null };
  } catch (e) { return fail(e); }
}
