import "server-only";
import { prisma } from "@/lib/prisma";
import { canAccessOwned, scope, type SessionUser } from "@/lib/scope";

/**
 * Contact.email 欄位級控制（規格 v0.4 Table 1）：
 * 僅「該客戶的負責業務／主管／管理者」可見；代理商永不可見；其他情況於「列表」以遮罩顯示。
 * 一律在伺服器端決定要不要 select／回傳 email，不靠畫面隱藏。
 */
export function canSeeContactEmail(s: SessionUser, customerOwnerId: string | null | undefined): boolean {
  return canAccessOwned(s, customerOwnerId); // 代理商 → false；REP 需為負責業務；MANAGER/ADMIN → true
}

/** 列表遮罩：a***@example.com；無法辨識格式則全遮 */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.indexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

/** 依權限整理聯絡人：可見者回傳完整 email；不可見者 email 一律 null（不帶遮罩原文）。mask=true 時回傳遮罩值（列表用）。 */
export function shapeContactEmail<T extends { email?: string | null }>(
  s: SessionUser, customerOwnerId: string | null | undefined, rows: T[], opts: { mask?: boolean } = {},
): (Omit<T, "email"> & { email: string | null })[] {
  const ok = canSeeContactEmail(s, customerOwnerId);
  return rows.map((r) => ({ ...r, email: ok ? (opts.mask ? maskEmail(r.email) : r.email ?? null) : null }));
}

/**
 * 客戶的聯絡人清單（伺服器端明確 select）。
 * 先以 scope 驗證客戶可見，再依 canSeeContactEmail 決定是否 select email；不可見者查詢本身就不取 email。
 * 代理商 / 非負責業務 → 回傳空陣列（客戶本身不可見）。
 */
export async function loadContacts(s: SessionUser, customerId: string) {
  const cust = await prisma.customer.findFirst({ where: { AND: [{ id: customerId }, scope.customer(s)] }, select: { ownerId: true } });
  if (!cust) return [];
  const withEmail = canSeeContactEmail(s, cust.ownerId);
  const rows = await prisma.contact.findMany({
    where: { customerId },
    select: { id: true, name: true, title: true, phone: true, ...(withEmail ? { email: true } : {}) },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, title: r.title, phone: r.phone, email: withEmail ? ((r as { email?: string | null }).email ?? null) : null }));
}
