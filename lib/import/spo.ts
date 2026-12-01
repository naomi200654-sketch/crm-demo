/**
 * SPO 特價匯入（報價核對檔 Step3 形狀）：生效日期、到期日、代理商、終端客戶、P/N、月數量、原/新 Cost、原/新 Resale、備註、狀態。
 * 「新 Cost」核准後即代理商進貨價（下單價格解析使用）。冪等鍵：代理商+P/N+生效日+終端客戶(正規化)。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, expandKeys, loadAliasIndex, makeGetter, newReport, parseDateLoose, short, toTaipeiMidnight, toUsd, twdFields, ymd } from "./common";
import { nameScore, normalizeName } from "./normalize";
import { loadDists, makeDistResolver } from "./distributors";
import type { Records } from "./table";

export const SPO_STATUS = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "EXPIRED"] as const;
export function normSpoStatus(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  if (/核准|approved/.test(t) && !/待|未/.test(t)) return "APPROVED";
  if (/待|pending/.test(t)) return "PENDING";
  if (/駁回|reject/.test(t)) return "REJECTED";
  if (/失效|過期|expired/.test(t)) return "EXPIRED";
  if (/草稿|draft/.test(t)) return "DRAFT";
  return null;
}

export async function runSpo(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("spo", ctx, rec.rows.length);
  const g = makeGetter(map);
  const tw = twdFields(rec.headers, map, ctx);
  const [dists, prods, aliasIdx, customers] = await Promise.all([
    loadDists(db), db.product.findMany({ select: { id: true, model: true } }), loadAliasIndex(db, ["COMPANY"]),
    db.customer.findMany({ where: { source: { not: "DEMO" } }, select: { id: true, name: true, nameZh: true, distributorId: true } }),
  ]);
  const dr = makeDistResolver(dists);
  const fileDist = (ctx.distributorCode ? dr.byCode.get(ctx.distributorCode.toLowerCase()) : null) ?? dr.resolveText(ctx.sheetName ?? "") ?? dr.resolveText(ctx.fileName);
  const pm = new Map(prods.map((p) => [p.model.toUpperCase(), p.id]));
  const ck = customers.map((c) => ({ c, keys: expandKeys(aliasIdx, ["COMPANY"], [c.name, c.nameZh]) }));
  const existing = await db.specialPrice.findMany({ select: { id: true, distributorId: true, productId: true, validFrom: true, customerNameRaw: true, newCost: true, newResale: true, validTo: true, monthlyQty: true, status: true } });
  const seen = new Set<string>();
  for (const r of rec.rows) {
    const warns: string[] = [];
    const pn = g.str(r.cells, "pn").replace(/\s+/g, "");
    const from = parseDateLoose(g.raw(r.cells, "validFrom")) ?? parseDateLoose(g.str(r.cells, "validFrom"));
    const newCost = toUsd(g.num(r.cells, "newCost"), "newCost", tw, ctx.fx);
    if (!pn && !from && newCost === null) continue;
    const distRaw = g.str(r.cells, "distributor");
    const dist = (distRaw ? dr.resolveText(distRaw) : null) ?? fileDist;
    if (!dist) { addRow(rep, r.rowNo, "error", "找不到代理商（請填代理商欄、檔名或指定參數）"); continue; }
    const pid = pm.get(pn.toUpperCase());
    if (!pid) { addRow(rep, r.rowNo, "error", `P/N「${pn || "空白"}」不在產品主檔`); continue; }
    if (!from) { addRow(rep, r.rowNo, "error", "生效日期缺少或格式不正確"); continue; }
    if (newCost === null || newCost < 0) { addRow(rep, r.rowNo, "error", "新 Cost 缺少或不是數字"); continue; }
    const to = parseDateLoose(g.raw(r.cells, "validTo")) ?? parseDateLoose(g.str(r.cells, "validTo"));
    if (to && to < from) { addRow(rep, r.rowNo, "error", "到期日早於生效日"); continue; }
    const custRaw = g.str(r.cells, "customer") || null;
    let customerId: string | null = null;
    if (custRaw) {
      const keys = expandKeys(aliasIdx, ["COMPANY"], [custRaw]);
      const pool = ck.filter((x) => x.c.distributorId === dist.id);
      const hit = pool.find((x) => x.keys.some((k) => keys.includes(k))) ?? ck.find((x) => x.keys.some((k) => keys.includes(k)));
      if (hit) customerId = hit.c.id;
      else {
        const near = ck.map((x) => ({ x, s: Math.max(0, ...x.keys.flatMap((a) => keys.map((b) => nameScore(a, b)))) })).sort((a, b) => b.s - a.s)[0];
        warns.push(`終端客戶「${short(custRaw, 20)}」未對到客戶主檔，只存原文${near && near.s >= 0.6 ? `（相近：${near.x.c.nameZh || near.x.c.name}）` : ""}`);
      }
    }
    const status = normSpoStatus(g.str(r.cells, "status")) ?? "PENDING";
    const data = {
      distributorId: dist.id, productId: pid, customerId, customerNameRaw: custRaw, validFrom: toTaipeiMidnight(from), validTo: to ? toTaipeiMidnight(to) : null,
      monthlyQty: g.num(r.cells, "monthlyQty") !== null ? Math.round(g.num(r.cells, "monthlyQty")!) : null,
      origCost: toUsd(g.num(r.cells, "origCost"), "origCost", tw, ctx.fx), origResale: toUsd(g.num(r.cells, "origResale"), "origResale", tw, ctx.fx),
      newCost, newResale: toUsd(g.num(r.cells, "newResale"), "newResale", tw, ctx.fx), note: g.str(r.cells, "note") || null,
    };
    const key = `${dist.id}|${pid}|${data.validFrom.getTime()}|${normalizeName(custRaw ?? "")}`;
    if (seen.has(key)) { addRow(rep, r.rowNo, "skip", "檔案內重複列"); continue; }
    seen.add(key);
    const ex = existing.find((e) => e.distributorId === dist.id && e.productId === pid && e.validFrom.getTime() === data.validFrom.getTime() && normalizeName(e.customerNameRaw ?? "") === normalizeName(custRaw ?? ""));
    const label = `${dist.code} ${pn} ${ymd(from)}${custRaw ? ` ${short(custRaw, 14)}` : ""} 新 Cost ${newCost}`;
    if (ex) {
      const same = ex.newCost === newCost && (ex.newResale ?? null) === data.newResale && (ex.monthlyQty ?? null) === data.monthlyQty && (ex.validTo?.getTime() ?? null) === (data.validTo?.getTime() ?? null);
      if (!same && !ctx.dryRun) await db.specialPrice.update({ where: { id: ex.id }, data });
      addRow(rep, r.rowNo, same ? "skip" : "update", label, warns);
    } else {
      if (!ctx.dryRun) {
        const approved = status === "APPROVED";
        const c = await db.specialPrice.create({ data: { ...data, status, requestedById: ctx.actorId, approvedById: approved ? ctx.actorId : null, approvedAt: approved ? new Date() : null, source: "IMPORT", importBatchId: ctx.batchId ?? null } });
        existing.push({ id: c.id, distributorId: c.distributorId, productId: c.productId, validFrom: c.validFrom, customerNameRaw: c.customerNameRaw, newCost: c.newCost, newResale: c.newResale, validTo: c.validTo, monthlyQty: c.monthlyQty, status: c.status });
      }
      if (status === "APPROVED") warns.push("匯入時標為已核准（由匯入者視為處長核准）");
      addRow(rep, r.rowNo, "create", label, warns);
    }
  }
  return rep;
}
