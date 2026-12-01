"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { assertRole } from "@/lib/scope";
import { fail, parseForm, zOpt, zReq, zRegion } from "@/lib/form";
import { checkPasswordPolicy, generateInitialPassword, hashPassword, verifyPassword } from "@/lib/security/password";
import { LOGIN_LIMIT, RateLimitError, takeToken } from "@/lib/security/rate-limit";
import { destroyUserSessions } from "@/lib/authn/sessions";
import { resetMfa } from "@/lib/authn/login";
import { DEMO_MODE_SECURITY_MSG, demoMode } from "@/lib/security/config";
import type { ActionResult } from "@/components/ui";

const userSchema = z.object({
  id: z.string().max(40).optional(),
  email: z.string().min(1, "請輸入 Email").max(120).email("Email 格式不正確").transform((v) => v.toLowerCase()),
  name: zReq("姓名", 60),
  nameZh: zOpt("中文姓名", 60),
  erpCode: zOpt("ERP 業務代號", 40),
  // 代理商帳號改由「代理商詳情 → 入口帳號」建立（獨立入口、強制 MFA、更嚴格密碼政策）
  role: z.enum(["ADMIN", "MANAGER", "REP"], { error: "角色不正確" }),
  region: zRegion,
  isDivisionHead: z.string().optional(),
  distributorId: z.string().max(40).optional(),
  isActive: z.string().optional(),
  password: z.string().max(100).optional(),
});

async function adminOnly() {
  const s = await requireSession();
  assertRole(s, "ADMIN");
  return s;
}

export async function saveUser(fd: FormData): Promise<ActionResult> {
  try {
    const s = await adminOnly();
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const v = parseForm(userSchema, fd);
    const data = {
      email: v.email, name: v.name, nameZh: v.nameZh, erpCode: v.erpCode, role: v.role, region: v.region,
      isDivisionHead: v.role === "MANAGER" && v.isDivisionHead === "on",
      isActive: v.isActive === "on",
    };
    if (v.id) {
      if (v.id === s.userId && (data.role !== "ADMIN" || !data.isActive)) throw new Error("不可停用或降級自己的帳號");
      const dup = await prisma.user.findFirst({ where: { email: data.email, id: { not: v.id } }, select: { id: true } });
      if (dup) throw new Error("此 Email 已被使用");
      const old = await prisma.user.findUnique({ where: { id: v.id }, select: { role: true, isActive: true } });
      if (!old) throw new Error("使用者不存在");
      if (old.role === "DISTRIBUTOR") throw new Error("代理商帳號請由代理商詳情頁管理");
      await prisma.user.update({ where: { id: v.id }, data });
      // 停用或角色變更：立即踢出所有登入中的 session
      if (!data.isActive || old.role !== data.role) await destroyUserSessions(v.id);
      await logAudit(s.userId, "UPDATE", "User", v.id, { email: data.email, role: data.role, isActive: data.isActive, isDivisionHead: data.isDivisionHead, from: old });
    } else {
      const bad = checkPasswordPolicy(v.password ?? "", { role: data.role, email: data.email });
      if (bad) throw new Error(bad);
      const dup = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } });
      if (dup) throw new Error("此 Email 已被使用");
      const c = await prisma.user.create({ data: { ...data, passwordHash: await hashPassword(v.password!), mustChangePassword: true } });
      await logAudit(s.userId, "CREATE", "User", c.id, { email: data.email, role: data.role });
    }
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const pwSchema = z.object({ id: zReq("使用者", 40), password: z.string({ error: "請輸入新密碼" }).max(100), confirmPassword: z.string().max(100).optional() });

export async function resetPassword(fd: FormData): Promise<ActionResult> {
  try {
    const s = await adminOnly();
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const v = parseForm(pwSchema, fd);
    const u = await prisma.user.findFirst({ where: { id: v.id, role: { not: "DISTRIBUTOR" } }, select: { id: true, role: true, email: true } });
    if (!u) throw new Error("使用者不存在");
    // 重設「其他 ADMIN」的密碼需二次確認：輸入自己目前的密碼
    if (u.role === "ADMIN" && u.id !== s.userId) {
      if (!takeToken(`reauth:${s.userId}`, LOGIN_LIMIT)) {
        await logAudit(s.userId, "ACCESS_DENIED", "User", u.id, { field: "password_reset", reason: "reauth_rate_limited" });
        throw new RateLimitError("密碼確認嘗試過於頻繁，請稍後再試");
      }
      const me = await prisma.user.findUnique({ where: { id: s.userId }, select: { passwordHash: true } });
      if (!v.confirmPassword || !me || !(await verifyPassword(v.confirmPassword, me.passwordHash))) {
        await logAudit(s.userId, "ACCESS_DENIED", "User", u.id, { field: "password_reset", reason: "reauth_failed" });
        throw new Error("重設其他管理者的密碼，需輸入您自己的目前密碼確認");
      }
    }
    const bad = checkPasswordPolicy(v.password ?? "", { role: u.role, email: u.email });
    if (bad) throw new Error(bad);
    await prisma.user.update({
      where: { id: u.id },
      data: {
        passwordHash: await hashPassword(v.password!),
        failedLogins: 0,
        lockedUntil: null,
        ...(u.id !== s.userId ? { mustChangePassword: true } : {}),
      },
    });
    if (u.id !== s.userId) await destroyUserSessions(u.id); // 被重設者的既有登入全部失效
    await logAudit(s.userId, "UPDATE", "User", u.id, { field: "password_reset", reauth: u.role === "ADMIN" && u.id !== s.userId }); // 不記錄密碼內容
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export type OneTimePasswordResult =
  | { ok: true; password: string; email: string; name: string }
  | { ok: false; error: string };

/** 管理者為內部帳號產生隨機一次性密碼：mustChangePassword=true、解除鎖定、踢出 session（密碼只回傳這一次） */
export async function issueOneTimePassword(id: string, confirmPassword?: string): Promise<OneTimePasswordResult> {
  try {
    const s = await adminOnly();
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const u = await prisma.user.findFirst({ where: { id: String(id).slice(0, 40), role: { not: "DISTRIBUTOR" } }, select: { id: true, role: true, email: true, name: true } });
    if (!u) throw new Error("使用者不存在");
    if (u.id === s.userId) throw new Error("不可對自己產生一次性密碼，請至「帳號安全設定」變更密碼");
    if (u.role === "ADMIN") {
      if (!takeToken(`reauth:${s.userId}`, LOGIN_LIMIT)) {
        await logAudit(s.userId, "ACCESS_DENIED", "User", u.id, { field: "one_time_password", reason: "reauth_rate_limited" });
        throw new RateLimitError("密碼確認嘗試過於頻繁，請稍後再試");
      }
      const validFormat = typeof confirmPassword === "string" && confirmPassword.length > 0 && confirmPassword.length <= 200;
      const me = validFormat ? await prisma.user.findUnique({ where: { id: s.userId }, select: { passwordHash: true } }) : null;
      if (!validFormat || !me || !(await verifyPassword(confirmPassword, me.passwordHash))) {
        await logAudit(s.userId, "ACCESS_DENIED", "User", u.id, { field: "one_time_password", reason: "reauth_failed" });
        throw new Error("重設其他管理者的密碼，需輸入您自己的目前密碼確認");
      }
    }
    const password = generateInitialPassword();
    await prisma.user.update({
      where: { id: u.id },
      data: { passwordHash: await hashPassword(password), mustChangePassword: true, failedLogins: 0, lockedUntil: null },
    });
    await destroyUserSessions(u.id);
    await logAudit(s.userId, "UPDATE", "User", u.id, { field: "one_time_password", reauth: u.role === "ADMIN" }); // 絕不記錄密碼內容
    revalidatePath("/admin/users");
    return { ok: true, password, email: u.email, name: u.name };
  } catch (e) {
    return fail(e);
  }
}

/** 管理者解除帳號鎖定（lockedUntil=null, failedLogins=0） */
export async function unlockUser(id: string): Promise<ActionResult> {
  try {
    const s = await adminOnly();
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const u = await prisma.user.findFirst({ where: { id: String(id).slice(0, 40), role: { not: "DISTRIBUTOR" } }, select: { id: true } });
    if (!u) throw new Error("使用者不存在");
    await prisma.user.update({ where: { id: u.id }, data: { lockedUntil: null, failedLogins: 0 } });
    await logAudit(s.userId, "UPDATE", "User", u.id, { field: "unlock" });
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 管理者快速切換內部帳號啟用／停用（不可停用自己；停用立即踢出 session） */
export async function toggleUserActive(id: string, active: boolean): Promise<ActionResult> {
  try {
    const s = await adminOnly();
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const u = await prisma.user.findFirst({ where: { id: String(id).slice(0, 40), role: { not: "DISTRIBUTOR" } }, select: { id: true } });
    if (!u) throw new Error("使用者不存在");
    const isActive = active === true;
    if (u.id === s.userId && !isActive) throw new Error("不可停用自己的帳號");
    await prisma.user.update({ where: { id: u.id }, data: { isActive } });
    if (!isActive) await destroyUserSessions(u.id);
    await logAudit(s.userId, "UPDATE", "User", u.id, { isActive });
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 管理者重設某使用者的 MFA（清除密鑰與備用碼、踢出所有 session；下次登入重新綁定） */
export async function resetUserMfa(id: string): Promise<ActionResult> {
  try {
    const s = await adminOnly();
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };
    const u = await prisma.user.findFirst({ where: { id: String(id).slice(0, 40), role: { not: "DISTRIBUTOR" } }, select: { id: true } });
    if (!u) throw new Error("使用者不存在");
    await resetMfa(u.id, s.userId);
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
