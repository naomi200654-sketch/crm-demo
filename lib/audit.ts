import "server-only";
import { prisma } from "@/lib/prisma";

/**
 * 稽核紀錄：此檔只提供「新增」。全專案不得 update / delete AuditLog（SQLite trigger 亦會阻擋）。
 * action: VIEW | CREATE | UPDATE | DELETE | EXPORT | LOGIN | LOGOUT | LOGIN_FAILED | ACCOUNT_LOCKED | MFA_ENABLE | MFA_RESET | PASSWORD_CHANGE | UPLOAD | DOWNLOAD | ACCESS_DENIED | IMPORT | STAGE_CHANGE | APPROVE | REJECT | TRANSFER
 */
const MAX_DETAIL = 4000;
/** 序列化 detail；超長時不硬切字串，而是改存合法 JSON：{"truncated":true,"originalLength":n,"preview":"…"} */
export function auditDetailJson(detail: unknown): string {
  let json: string;
  try { json = JSON.stringify(detail) ?? "null"; } catch { return JSON.stringify({ truncated: true, error: "unserializable" }); }
  if (json.length <= MAX_DETAIL) return json;
  const chars = Array.from(json); // 以字碼點切，不會切到代理對中間
  let n = 3000;
  let out = JSON.stringify({ truncated: true, originalLength: json.length, preview: chars.slice(0, n).join("") });
  while (out.length > MAX_DETAIL && n > 0) { n = Math.floor(n * 0.8); out = JSON.stringify({ truncated: true, originalLength: json.length, preview: chars.slice(0, n).join("") }); }
  return out;
}

export async function logAudit(userId: string, action: string, tableName: string, recordId: string, detail?: unknown, distributorId?: string | null) {
  try {
    await prisma.auditLog.create({
      data: { userId, action, tableName, recordId, distributorId: distributorId ?? null, detail: detail === undefined ? null : auditDetailJson(detail) },
    });
  } catch (e) {
    console.error("audit failed", e);
  }
}
