/**
 * Price Book 匯入：Internal xlsx（雙列表頭，例如工作表 20260626）與 External CSV（2025 版）。
 * - PriceBook（name+生效日唯一）＋ PriceBookEntry（Disty Cost、<1Ku、1-10Ku、11-30Ku、>50K）；Product 以 P/N 為鍵 upsert。
 * - Internal 最新生效日者標為 CURRENT，其餘 HISTORICAL；產品狀態由「是否在現行書」推導。
 * - floorPrice 暫設為 Disty Cost（floorNote 標「暫定，待確認」）。
 * Internal PB 屬內部資料：代理商只能透過下單頁看到自己的價格（這裡不提供任何代理商端讀取）。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, makeGetter, newReport, parseDateLoose, short, toTaipeiMidnight } from "./common";
import type { Records } from "./table";

export const PRODUCT_LINES = ["USB Audio Codec", "DSP and Codec", "USB Audio Controller", "Wireless Audio", "Accessory Chips", "NRE", "Others"];
const EXT_BLOCKS = ["Headset", "Speaker", "Microphone", "Sound Station", "Audio Processor", "3rd Party"];
/**
 * 現行書與 Change Note 不一致、需人工確認的料號（P/N → 說明）。
 * 2026-11-19 處長確認：ZQ6200、ZQ7100 保留在價格書，為正常銷售料號 → 已移出此清單。
 */
export const PENDING_CONFIRM: Record<string, string> = {};
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function parseEffective(text: string): Date | null {
  const m = /([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(20\d{2})/.exec(text);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return new Date(Date.UTC(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()] - 1, +m[2]));
  const d = /(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (d) return new Date(Date.UTC(+d[1], +d[2] - 1, +d[3]));
  return null;
}
export const bookName = (eff: Date, internal: boolean) => `${eff.getUTCFullYear()} H${eff.getUTCMonth() < 6 ? 1 : 2} Price Book (${internal ? "Internal" : "External"})`;
const r6 = (n: number | null) => (n === null ? null : Math.round(n * 1e6) / 1e6);
const cleanApp = (s: string) => s.replace(/\s+/g, " ").trim();
const validPn = (s: string) => /^[A-Za-z][A-Za-z0-9\-+()/.]{2,24}$/.test(s);

export async function runPriceBook(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("pricebook", ctx, rec.rows.length);
  const g = makeGetter(map);
  const internal = g.has("application");
  // 生效日：參數 > 檔內欄位 > 標題列以上文字 > 檔名
  let eff: Date | null = ctx.effectiveDate ? parseDateLoose(ctx.effectiveDate) : null;
  if (!eff && g.has("effectiveDate")) for (const r of rec.rows) { eff = parseDateLoose(g.raw(r.cells, "effectiveDate")) ?? parseDateLoose(g.str(r.cells, "effectiveDate")); if (eff) break; }
  if (!eff) eff = parseEffective(ctx.preamble ?? "") ?? parseEffective(ctx.fileName);
  if (!eff) { rep.errors.push({ row: 0, reason: "找不到生效日（請以 --effective YYYY-MM-DD 指定）" }); return rep; }
  const name = bookName(eff, internal);
  const sourceFile = ctx.fileName + (ctx.sheetName ? ` / ${ctx.sheetName}` : "");
  rep.extra.effective = Number(`${eff.getUTCFullYear()}${String(eff.getUTCMonth() + 1).padStart(2, "0")}${String(eff.getUTCDate()).padStart(2, "0")}`);
  rep.warnings.push(`價格書：${name}，生效日 ${eff.toISOString().slice(0, 10)}，${internal ? "內部版（Internal）" : "對外版（External）"}`);

  const effDate = toTaipeiMidnight(eff);
  const book = await db.priceBook.findUnique({ where: { name_effectiveDate: { name, effectiveDate: effDate } }, include: { entries: true } });
  const entryByProduct = new Map((book?.entries ?? []).map((e) => [e.productId, e]));
  const products = await db.product.findMany({ select: { id: true, model: true, family: true, productLine: true, package: true, description: true } });
  const byModel = new Map(products.map((p) => [p.model.toUpperCase(), p]));
  let bookId = book?.id ?? null;
  if (!ctx.dryRun && !bookId) {
    const b = await db.priceBook.create({ data: { name, kind: internal ? "INTERNAL" : "EXTERNAL", effectiveDate: effDate, currency: "USD", sourceFile, status: "HISTORICAL", source: "REFERENCE", note: internal ? "內部價目（含 Disty Cost）；代理商不得直接檢視" : "對外價目（External）。2025-01-01 版僅含 Jan 版獨有 SKU（完整版未取得）" } });
    bookId = b.id;
  }
  const seen = new Set<string>();
  for (const r of rec.rows) {
    const pn = g.str(r.cells, "pn").replace(/\s+/g, "");
    if (!pn) continue;
    const cost = g.num(r.cells, "distyCost");
    if (!validPn(pn) || cost === null) { if (pn.length < 40) addRow(rep, r.rowNo, "skip", `「${short(pn, 20)}」不是資料列（略過）`); continue; }
    if (seen.has(pn.toUpperCase())) { addRow(rep, r.rowNo, "skip", `${pn} 在檔案內重複`); continue; }
    seen.add(pn.toUpperCase());
    const app = cleanApp(g.str(r.cells, "application"));
    const notes = g.str(r.cells, "remark");
    const block = EXT_BLOCKS.find((b) => notes.toLowerCase().includes(b.toLowerCase()));
    const vals = { distyCost: r6(cost)!, priceLt1k: r6(g.num(r.cells, "priceLt1k")), price1to10k: r6(g.num(r.cells, "price1to10k")), price11to30k: r6(g.num(r.cells, "price11to30k")), priceGt50k: r6(g.num(r.cells, "priceGt50k")) };
    const warns: string[] = [];
    if (internal && app && !PRODUCT_LINES.includes(app)) warns.push(`Application「${app}」不在已知產品線`);
    if (PENDING_CONFIRM[pn.toUpperCase()] && internal) warns.push(PENDING_CONFIRM[pn.toUpperCase()]);
    const remark = internal ? notes || null : notes || null;
    let prod = byModel.get(pn.toUpperCase());
    const pdata = { package: g.str(r.cells, "package") || null, description: g.str(r.cells, "description") || null, project: g.str(r.cells, "project") || null };
    if (!prod) {
      if (!ctx.dryRun) {
        const c = await db.product.create({ data: { model: pn, family: app || block || "未分類", productLine: internal ? app || null : null, package: pdata.package, description: pdata.description, project: pdata.project, source: "REFERENCE", asp: vals.price1to10k ?? vals.priceLt1k ?? 0, floorPrice: vals.distyCost, floorNote: "暫定（= Disty Cost），待確認" } });
        prod = { id: c.id, model: c.model, family: c.family, productLine: c.productLine, package: c.package, description: c.description };
        byModel.set(pn.toUpperCase(), prod);
      }
    } else if (!ctx.dryRun) {
      const upd: Record<string, unknown> = {};
      if (internal) { if (app) { upd.family = app; upd.productLine = app; } if (pdata.project) upd.project = pdata.project; if (pdata.package) upd.package = pdata.package; if (pdata.description) upd.description = pdata.description; }
      else { if (!prod.package && pdata.package) upd.package = pdata.package; if (!prod.description && pdata.description) upd.description = pdata.description; }
      if (Object.keys(upd).length) await db.product.update({ where: { id: prod.id }, data: upd });
    }
    const ex = prod ? entryByProduct.get(prod.id) : undefined;
    let action: "create" | "update" | "skip" = "create";
    if (ex) {
      const same = ex.distyCost === vals.distyCost && ex.priceLt1k === vals.priceLt1k && ex.price1to10k === vals.price1to10k && ex.price11to30k === vals.price11to30k && ex.priceGt50k === vals.priceGt50k && (ex.remark ?? null) === remark;
      action = same ? "skip" : "update";
    }
    if (!ctx.dryRun && prod && bookId) {
      if (action !== "skip") await db.priceBookEntry.upsert({ where: { priceBookId_productId: { priceBookId: bookId, productId: prod.id } }, create: { priceBookId: bookId, productId: prod.id, ...vals, remark }, update: { ...vals, remark } });
    }
    addRow(rep, r.rowNo, action, `${pn}${prod ? "" : "（新產品）"} ${app || block || ""} Cost ${vals.distyCost}${vals.priceLt1k !== null ? `／<1K ${vals.priceLt1k}` : ""}`, warns);
  }
  if (!ctx.dryRun) await refreshPriceBookState(db);
  return rep;
}

/** 重新計算：Internal 最新生效日為 CURRENT；產品狀態、暫定底價、ASP 依現行書推導（冪等） */
export async function refreshPriceBookState(db: Db) {
  const books = await db.priceBook.findMany({ where: { status: { not: "DRAFT" } }, orderBy: { effectiveDate: "desc" }, select: { id: true, kind: true, effectiveDate: true, name: true } });
  // 有 Internal 版以其最新者為現行；否則（只載入對外版時）以最新生效的 External 為現行。DRAFT（人工建立、尚未啟用）不動
  const cur = books.find((b) => b.kind === "INTERNAL") ?? books[0];
  for (const b of books) await db.priceBook.update({ where: { id: b.id }, data: { status: b.id === cur?.id ? "CURRENT" : "HISTORICAL" } });
  if (!cur) return;
  const entries = await db.priceBookEntry.findMany({ select: { productId: true, distyCost: true, priceLt1k: true, price1to10k: true, priceBookId: true } });
  const dateOf = new Map(books.map((b) => [b.id, b.effectiveDate.getTime()]));
  const nameOf = new Map(books.map((b) => [b.id, b.name]));
  const latest = new Map<string, (typeof entries)[number]>();
  const inCurrent = new Set<string>();
  for (const e of entries) {
    if (e.priceBookId === cur.id) inCurrent.add(e.productId);
    const l = latest.get(e.productId);
    if (!l || dateOf.get(e.priceBookId)! > dateOf.get(l.priceBookId)!) latest.set(e.productId, e);
  }
  const prods = await db.product.findMany({ where: { id: { in: [...latest.keys()] } }, select: { id: true, model: true, status: true, floorNote: true, asp: true } });
  for (const p of prods) {
    const l = latest.get(p.id)!;
    const upd: Record<string, unknown> = {};
    if (inCurrent.has(p.id)) {
      const pend = PENDING_CONFIRM[p.model.toUpperCase()];
      upd.status = pend ? "PENDING_CONFIRM" : "ACTIVE"; upd.statusNote = pend ?? null; upd.isActive = true;
    } else {
      upd.status = "DISCONTINUED"; upd.statusNote = `僅存在於歷史版 Price Book（${nameOf.get(l.priceBookId)}），現行書未列`; upd.isActive = false;
    }
    if (!p.floorNote || p.floorNote.startsWith("暫定")) { upd.floorPrice = l.distyCost; upd.floorNote = "暫定（= Disty Cost），待確認"; }
    if (!p.asp) upd.asp = l.price1to10k ?? l.priceLt1k ?? 0;
    await db.product.update({ where: { id: p.id }, data: upd });
  }
}
