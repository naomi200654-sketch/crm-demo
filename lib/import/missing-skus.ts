/** 匯入時「不在產品主檔」的料號補建（示範站：清單為空）。 */
import type { Db } from "./common";

export const PENDING_PRICE = "PENDING_PRICE";
export type MissingSku = { model: string; family: string; productLine: string | null; description: string; note: string; unsure?: string; seenAs: string[] };
export const MISSING_SKUS: MissingSku[] = []; // 示範站：不含真實料號清單

/** 包裝別字尾：TNR／T&R／TR（捲帶）、Tray 等，不影響料號本體 */
const PACKING = /\s*[(（]\s*(TNR|T&R|TR|TAPE\s*&?\s*REEL|REEL|TRAY)\s*[)）]\s*$|[-\s](TNR|T&R|TR)$/i;
/** 料號比對用：大寫、去空白；包裝別字尾去掉後回傳 { pn, packing } */
export function canonicalPn(raw: string): { pn: string; packing: string | null } {
  const t = raw.normalize("NFKC").trim();
  const m = PACKING.exec(t);
  const pn = (m ? t.slice(0, m.index) : t).replace(/\s+/g, "").toUpperCase();
  return { pn, packing: m ? (m[1] ?? m[2]).toUpperCase() : null };
}
/** 去掉 - 與空白後的寬鬆鍵（ZQ6200EVB ↔ ZQ6200-EVB） */
export const compactPn = (s: string) => s.replace(/[\s\-_]+/g, "").toUpperCase();

/** 冪等：只建立缺少的料號，既有料號不改動 */
export async function ensureMissingSkus(db: Db, actorId: string | null) {
  const created: string[] = [], existed: string[] = [];
  for (const s of MISSING_SKUS) {
    const cur = await db.product.findUnique({ where: { model: s.model }, select: { id: true } });
    if (cur) { existed.push(s.model); continue; }
    const p = await db.product.create({
      data: {
        model: s.model, family: s.family, productLine: s.productLine, description: s.description, status: PENDING_PRICE,
        statusNote: `待建價：不在 Price Book（${s.note}）${s.unsure ? `；待確認：${s.unsure}` : ""}`, source: "DTS_POS_GAP",
        floorPrice: 0, floorNote: "待建價", asp: 0, isActive: true,
      },
    });
    if (actorId) await db.auditLog.create({ data: { userId: actorId, action: "CREATE", tableName: "Product", recordId: p.id, detail: JSON.stringify({ model: s.model, status: PENDING_PRICE, reason: "2026-11-19 處長核准補建 DTS／POS 缺漏料號", seenAs: s.seenAs }) } });
    created.push(s.model);
  }
  return { created, existed };
}
