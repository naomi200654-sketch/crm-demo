import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";

/**
 * 站內通知（2026-12-02 會議：報備／訂單送出、核准、駁回都要主動通知，不必一直進來看）。
 * - 一律寫入 Notification（站內鈴鐺）。
 * - Email 掛點：Setting `notify.email.enabled` = "true" 時，只把信件內容寫進 logs/notify-outbox.jsonl 供日後串接；
 *   本版「不寄任何信」（沒有 SMTP 設定，預設關閉）。
 * - 通知內容只放代理商本來就看得到的資訊（單號、狀態、駁回理由），絕不放底價、報價單號或他家資料。
 */
export type NotifyKind =
  | "REG_SUBMITTED" | "REG_APPROVED" | "REG_REJECTED"
  | "ORDER_NEEDS_DIST_APPROVAL" | "ORDER_SUBMITTED" | "ORDER_DIST_REJECTED" | "ORDER_CONFIRMED" | "ORDER_REJECTED";

export const EMAIL_HOOK_KEY = "notify.email.enabled";

type Msg = { kind: NotifyKind; title: string; body?: string | null; link?: string | null };

async function emailHookEnabled(): Promise<boolean> {
  const s = await prisma.setting.findUnique({ where: { key: EMAIL_HOOK_KEY } }).catch(() => null);
  return s?.value === "true";
}

/** 寫入通知（去重複收件人、略過停用帳號）。失敗不影響主流程 */
export async function notifyUsers(userIds: (string | null | undefined)[], msg: Msg): Promise<number> {
  try {
    const ids = [...new Set(userIds.filter((x): x is string => !!x))];
    if (!ids.length) return 0;
    const users = await prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, email: true } });
    if (!users.length) return 0;
    await prisma.notification.createMany({
      data: users.map((u) => ({ userId: u.id, kind: msg.kind, title: msg.title.slice(0, 200), body: msg.body?.slice(0, 1000) ?? null, link: msg.link?.slice(0, 300) ?? null })),
    });
    if (await emailHookEnabled()) {
      const dir = path.resolve(process.cwd(), "logs");
      fs.mkdirSync(dir, { recursive: true });
      const lines = users.map((u) => JSON.stringify({ at: new Date().toISOString(), to: u.email, kind: msg.kind, subject: msg.title, body: msg.body ?? "" })).join("\n") + "\n";
      fs.appendFileSync(path.join(dir, "notify-outbox.jsonl"), lines, { mode: 0o600 });
    }
    return users.length;
  } catch (e) {
    console.error("[notify] failed", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** 代理商的負責業務；未指派時通知所有 ADMIN（避免沒人看到） */
export async function distributorReviewers(distributorId: string): Promise<string[]> {
  try { return await reviewersInner(distributorId); } catch (e) { console.error("[notify] reviewers", e); return []; }
}
async function reviewersInner(distributorId: string): Promise<string[]> {
  const d = await prisma.distributor.findUnique({ where: { id: distributorId }, select: { ownerId: true, owner: { select: { isActive: true } } } });
  if (d?.ownerId && d.owner?.isActive) return [d.ownerId];
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
  return admins.map((a) => a.id);
}

/** 代理商主管帳號（partnerRole = APPROVER） */
export async function distributorApprovers(distributorId: string): Promise<string[]> {
  try {
    const us = await prisma.user.findMany({ where: { distributorId, role: "DISTRIBUTOR", partnerRole: "APPROVER", isActive: true }, select: { id: true } });
    return us.map((u) => u.id);
  } catch (e) { console.error("[notify] approvers", e); return []; }
}

export async function partnerBase(distributorId: string): Promise<string | null> {
  try {
    const d = await prisma.distributor.findUnique({ where: { id: distributorId }, select: { portalSlug: true } });
    return d?.portalSlug ? `/partner/${d.portalSlug}` : null;
  } catch { return null; }
}

export function countUnread(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null } });
}
export function listNotifications(userId: string, take = 50) {
  return prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take, select: { id: true, kind: true, title: true, body: true, link: true, readAt: true, createdAt: true } });
}
export async function markAllRead(userId: string) {
  await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}
