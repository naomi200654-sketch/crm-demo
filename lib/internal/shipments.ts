import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { parseCsv } from "@/lib/csv";

export const SHIP_HEADERS = ["distributorCode", "model", "qty", "shipDate"] as const;
export type ShipErr = { row: number; reason: string };

/**
 * ERP 出貨 CSV 匯入（Phase 3 自動拋轉前的手動替代）。欄位：distributorCode, model, qty, shipDate（YYYY-MM-DD 或 YYYY/MM/DD）。
 * 全部檢核通過才入庫（單一交易）；任何一列錯誤整檔退回。
 */
export async function importShipmentsCsv(actorId: string, text: string): Promise<{ ok: true; count: number } | { ok: false; errors: ShipErr[]; totalErrors: number }> {
  const table = parseCsv(text);
  const head = (table[0] ?? []).map((h) => h.trim());
  if (SHIP_HEADERS.some((h, i) => head[i] !== h)) return { ok: false, errors: [{ row: 1, reason: `欄位標題需依序為：${SHIP_HEADERS.join(", ")}` }], totalErrors: 1 };
  const rows = table.slice(1);
  if (rows.length === 0) return { ok: false, errors: [{ row: 0, reason: "沒有資料列" }], totalErrors: 1 };
  if (rows.length > 20000) return { ok: false, errors: [{ row: 0, reason: "資料列數過多（上限 20000）" }], totalErrors: 1 };
  const [dists, prods] = await Promise.all([
    prisma.distributor.findMany({ select: { id: true, code: true } }), prisma.product.findMany({ select: { id: true, model: true } }),
  ]);
  const dm = new Map(dists.map((d) => [d.code.toLowerCase(), d.id])), pm = new Map(prods.map((p) => [p.model.toLowerCase(), p.id]));
  const errors: ShipErr[] = [], data: { distributorId: string; productId: string; qty: number; shipDate: Date }[] = [];
  rows.forEach((r, i) => {
    const row = i + 2, before = errors.length;
    const did = dm.get((r[0] ?? "").trim().toLowerCase()), pid = pm.get((r[1] ?? "").trim().toLowerCase());
    if (!did) errors.push({ row, reason: "代理商代碼不存在" });
    if (!pid) errors.push({ row, reason: "產品型號不存在" });
    const q = (r[2] ?? "").trim();
    if (!/^-?\d+$/.test(q) || Number(q) === 0 || Math.abs(Number(q)) > 100_000_000) errors.push({ row, reason: "數量必須是非 0 整數（退貨可為負數）" });
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec((r[3] ?? "").trim());
    const t = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
    if (!m || !t || t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3] || +m[1] < 2000) errors.push({ row, reason: "出貨日期格式不正確（YYYY-MM-DD）" });
    if (errors.length === before) data.push({ distributorId: did!, productId: pid!, qty: Number(q), shipDate: new Date(`${m![1]}-${m![2].padStart(2, "0")}-${m![3].padStart(2, "0")}T00:00:00+08:00`) });
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 200), totalErrors: errors.length };
  await prisma.shipment.createMany({ data });
  await logAudit(actorId, "IMPORT", "Shipment", "csv", { rows: data.length });
  return { ok: true, count: data.length };
}


/** 由預覽修正後的列寫入（伺服器端完整重驗，不信任 client） */
export async function importShipmentsRecords(actorId: string, records: { distributorCode: string; model: string; qty: string; shipDate: string }[]) {
  const lines = ["distributorCode,model,qty,shipDate", ...records.map((r) =>
    [r.distributorCode, r.model, r.qty, r.shipDate].map((v) => {
      const s = String(v ?? "").trim();
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",")
  )].join("\n") + "\n";
  return importShipmentsCsv(actorId, lines);
}
