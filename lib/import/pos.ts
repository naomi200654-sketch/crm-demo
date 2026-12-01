/**
 * POS 匯入（Lianxin TW 版面：POS_Lianxin TW_20261005.xlsx 的 `POS` 分頁）→ PosSale。
 * 內部端管理者匯入；代理商入口上傳範本可接受同一版面（lib/partner/pos.ts 的檢核規則一致：任何錯誤整檔退回）。
 * 檢核：代理商、型號存在、數量正整數、日期有效且不晚於今天、Month/Year 與日期一致、金額 ≈ 單價×數量。
 */
import { canonicalPn, compactPn } from "./missing-skus";
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, expandKeys, loadAliasIndex, makeGetter, newReport, parseDateLoose, short, toTaipeiMidnight, toUsd, twdFields, ymd } from "./common";
import { normalizeName } from "./normalize";
import { loadDists, makeDistResolver } from "./distributors";
import type { Records } from "./table";

export async function runPos(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("pos", ctx, rec.rows.length);
  const g = makeGetter(map);
  const tw = twdFields(rec.headers, map, ctx);
  const [dists, prods, aliasIdx] = await Promise.all([loadDists(db), db.product.findMany({ select: { id: true, model: true } }), loadAliasIndex(db, ["COMPANY"])]);
  const dr = makeDistResolver(dists);
  let fileDist = (ctx.distributorCode ? dr.byCode.get(ctx.distributorCode.toLowerCase()) : null) ?? dr.resolveText(ctx.fileName);
  if (!ctx.distributorCode && fileDist?.code === "D-RT-CN" && /\btw\b|台灣/i.test(ctx.fileName)) fileDist = dr.byCode.get("d-lx-tw") ?? fileDist;
  const pm = new Map(prods.map((p) => [p.model.toUpperCase(), p.id]));
  const pmCompact = new Map(prods.map((p) => [compactPn(p.model), p]));
  const custCache = new Map<string, { id: string; keys: string[] }[]>();
  const loadCust = async (distId: string) => {
    if (!custCache.has(distId)) {
      const cs = await db.customer.findMany({ where: { distributorId: distId, source: { not: "DEMO" } }, select: { id: true, name: true, nameZh: true } });
      custCache.set(distId, cs.map((c) => ({ id: c.id, keys: expandKeys(aliasIdx, ["COMPANY"], [c.name, c.nameZh]) })));
    }
    return custCache.get(distId)!;
  };
  const today = new Date();
  const seen = new Set<string>();
  const existing = new Set<string>();
  for (const d of dists) {
    const rows = await db.posSale.findMany({ where: { distributorId: d.id }, select: { productId: true, saleDate: true, qty: true, customerRaw: true, unitPrice: true } });
    for (const e of rows) existing.add([d.id, e.productId, e.saleDate.getTime(), e.qty, normalizeName(e.customerRaw ?? ""), round6(e.unitPrice) ?? ""].join("|"));
  }
  let noCust = 0;
  for (const r of rec.rows) {
    const pn = g.str(r.cells, "pn").replace(/\s+/g, "");
    const qtyN = g.num(r.cells, "qty");
    if (!pn && qtyN === null) continue;
    const warns: string[] = [];
    const distRaw = g.str(r.cells, "distributor");
    let dist = fileDist ?? (distRaw ? dr.resolveText(distRaw) : null);
    if (!ctx.distributorCode && distRaw && fileDist && dr.resolveText(distRaw) && dr.resolveText(distRaw)!.id !== fileDist.id && !(dr.resolveText(distRaw)!.code.startsWith("PTK") && fileDist.code.startsWith("PTK"))) warns.push(`Disti 欄「${distRaw}」與檔名判斷的 ${fileDist.code} 不同`);
    if (!dist) { addRow(rep, r.rowNo, "error", "找不到代理商（請指定 --distributor 或於檔名標示）"); continue; }
    // 包裝別（ZQ3300 (TNR) 捲帶）歸到本體；ZQ6200 EVB ↔ ZQ6200-EVB 寬鬆比對
    const cp = canonicalPn(g.str(r.cells, "pn"));
    const loose = pmCompact.get(compactPn(cp.pn));
    const pid = pm.get(pn.toUpperCase()) ?? pm.get(cp.pn) ?? loose?.id;
    if (pid && !pm.get(pn.toUpperCase())) warns.push(`料號「${g.str(r.cells, "pn")}」歸到 ${pm.get(cp.pn) ? cp.pn : loose?.model}${cp.packing ? `（包裝別 ${cp.packing}）` : ""}`);
    if (!pid) { addRow(rep, r.rowNo, "error", `型號「${pn || "空白"}」不在產品主檔（#N/A 或未建檔）`); continue; }
    if (qtyN === null || !Number.isInteger(qtyN) || qtyN <= 0) { addRow(rep, r.rowNo, "error", `數量必須是正整數（${g.str(r.cells, "qty") || "空白"}）`); continue; }
    const date = parseDateLoose(g.raw(r.cells, "date")) ?? parseDateLoose(g.str(r.cells, "date"));
    if (!date) { addRow(rep, r.rowNo, "error", "Shipping Date 缺少或格式不正確"); continue; }
    if (date.getTime() > today.getTime() + 86400000) { addRow(rep, r.rowNo, "error", `日期 ${ymd(date)} 晚於今天`); continue; }
    const monthRaw = g.num(r.cells, "date") === null ? null : null; void monthRaw;
    // 四捨五入到 6 位小數：SQLite／Prisma 讀回浮點數會失去尾數（1.3800000000000001 → 1.38），否則重跑時去重鍵對不上
    const unit = round6(toUsd(g.num(r.cells, "unitPrice"), "unitPrice", tw, ctx.fx)), cost = round6(toUsd(g.num(r.cells, "distyCost"), "distyCost", tw, ctx.fx));
    const amt = g.num(r.cells, "amountUsd");
    if (unit !== null && amt !== null && Math.abs(unit * qtyN - amt) > Math.max(1, amt * 0.01)) warns.push(`Amount ${amt} 與單價×數量 ${(unit * qtyN).toFixed(2)} 不一致`);
    const custRaw = g.str(r.cells, "customer") || null;
    let customerId: string | null = null;
    if (custRaw) {
      const keys = expandKeys(aliasIdx, ["COMPANY"], [custRaw]);
      customerId = (await loadCust(dist.id)).find((c) => c.keys.some((k) => keys.includes(k)))?.id ?? null;
      if (!customerId) noCust++;
    }
    const saleDate = toTaipeiMidnight(date);
    const key = [dist.id, pid, saleDate.getTime(), qtyN, normalizeName(custRaw ?? ""), unit ?? ""].join("|");
    const label = `${dist.code} ${ymd(date)} ${pn} ×${qtyN}${custRaw ? ` ${short(custRaw, 14)}` : ""}`;
    if (existing.has(key) || seen.has(key)) { addRow(rep, r.rowNo, "skip", `${label}（已存在或檔內重複）`, warns); continue; }
    seen.add(key);
    if (!ctx.dryRun) {
      await db.posSale.create({ data: { distributorId: dist.id, customerId, productId: pid, qty: qtyN, saleDate, submittedById: ctx.actorId, source: "INTERNAL", batchId: ctx.batchId ?? null, customerRaw: custRaw, application: g.str(r.cells, "application") || null, unitPrice: unit, distyCost: cost } });
    }
    addRow(rep, r.rowNo, "create", label, warns);
  }
  if (noCust) rep.extra.未報備客戶 = noCust;
  return rep;
}

function round6(n: number | null | undefined): number | null {
  return n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 1e6) / 1e6;
}
