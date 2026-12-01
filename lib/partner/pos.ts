import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { parseCsv } from "@/lib/csv";
import { validateOoxml } from "@/lib/files/zipcheck";
import { fileExt } from "@/lib/files/validate";
import type { PartnerCtx } from "@/lib/partner/tenant";

export const POS_MAX_BYTES = 5 * 1024 * 1024;
export const POS_MAX_ROWS = 2000;
export const POS_HEADERS = ["Distributor", "客戶名稱", "產品型號", "數量", "銷售日期"] as const;
const POS_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv", "application/csv", "application/vnd.ms-excel",
]);

export type RowError = { row: number; reason: string };
export type PosParse = { ok: true; rows: ParsedRow[] } | { ok: false; errors: RowError[]; totalErrors: number };
type ParsedRow = { customerId: string; productId: string; qty: number; saleDate: Date };

const nk = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

/** 明確 select：客戶只給名稱與 id（且限定屬於自己） */
export function listOwnCustomers(ctx: PartnerCtx) {
  return prisma.customer.findMany({ where: { distributorId: ctx.distributorId }, orderBy: { name: "asc" }, select: { id: true, name: true, nameZh: true } });
}

export function listPos(ctx: PartnerCtx, take = 200) {
  return prisma.posSale.findMany({
    where: { distributorId: ctx.distributorId }, orderBy: [{ saleDate: "desc" }, { createdAt: "desc" }], take: Math.min(take, 500),
    select: { id: true, qty: true, saleDate: true, source: true, customer: { select: { name: true, nameZh: true } }, product: { select: { model: true } } },
  });
}

const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); // Asia/Taipei 今天 YYYY-MM-DD

function parseDate(v: unknown): { date?: Date; error?: string } {
  let y: number, m: number, d: number;
  if (v instanceof Date) { y = v.getUTCFullYear(); m = v.getUTCMonth() + 1; d = v.getUTCDate(); }
  else if (typeof v === "string") {
    const x = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(v.trim());
    if (!x) return { error: "銷售日期格式不正確（需為 YYYY-MM-DD 或 YYYY/MM/DD）" };
    [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  } else return { error: "銷售日期格式不正確（需為 YYYY-MM-DD 或 YYYY/MM/DD）" };
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 2000) return { error: "銷售日期不是有效日期" };
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (iso > today()) return { error: "銷售日期不可晚於今天" };
  return { date: new Date(`${iso}T00:00:00+08:00`) };
}

function parseQty(v: unknown): { qty?: number; error?: string } {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  if (!Number.isInteger(n) || n <= 0) return { error: "數量必須是正整數" };
  if (n > 100_000_000) return { error: "數量過大" };
  return { qty: n };
}

function cellText(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return "";
  if (v instanceof Date || typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return cellText(o.result as ExcelJS.CellValue);
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((x) => x.text).join("");
    if (typeof o.text === "string") return o.text;
  }
  return String(v);
}

/** 檔案層檢核：副檔名、MIME、大小、magic bytes（任一失敗即拒絕） */
export function validatePosUpload(f: { name: string; type: string; size: number; buffer: Buffer }): string | null {
  const ext = fileExt(f.name);
  if (ext !== ".xlsx" && ext !== ".csv") return "僅接受 .xlsx 或 .csv 檔";
  if (f.size === 0 || f.buffer.length === 0) return "檔案是空的";
  if (f.size > POS_MAX_BYTES || f.buffer.length > POS_MAX_BYTES) return "檔案超過 5MB 上限";
  if (!POS_MIMES.has(f.type)) return "檔案 MIME 類型不被接受";
  if (ext === ".xlsx") return validateOoxml(f.buffer, ".xlsx");
  for (let i = 0; i < Math.min(f.buffer.length, 65536); i++) {
    const c = f.buffer[i];
    if (c === 0 || (c < 32 && c !== 9 && c !== 10 && c !== 13)) return "檔案內容不是 CSV 文字";
  }
  return null;
}

async function readTable(f: { name: string; buffer: Buffer }): Promise<unknown[][]> {
  if (fileExt(f.name) === ".csv") {
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(f.buffer); } catch { throw new Error("CSV 請存成 UTF-8 編碼"); }
    return parseCsv(text);
  }
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(f.buffer as unknown as ExcelJS.Buffer); } catch { throw new Error("無法讀取 Excel 檔，請使用系統提供的範本"); }
  const ws = wb.getWorksheet("POS") ?? wb.worksheets[0];
  if (!ws) throw new Error("Excel 檔沒有工作表");
  if (ws.rowCount > POS_MAX_ROWS + 50) throw new Error(`資料列數過多（上限 ${POS_MAX_ROWS} 列）`);
  const out: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    const cells: unknown[] = [];
    for (let c = 1; c <= POS_HEADERS.length; c++) cells.push(cellText(row.getCell(c).value));
    (cells as unknown[] & { __row?: number }).__row = n;
    out.push(cells);
  });
  return out;
}

/** 依範本逐列檢核；任何一列錯誤 → 整檔退回，列出所有錯誤列號與原因 */
export async function parsePosFile(ctx: PartnerCtx, f: { name: string; type: string; size: number; buffer: Buffer }): Promise<PosParse> {
  const bad = validatePosUpload(f);
  if (bad) return { ok: false, errors: [{ row: 0, reason: bad }], totalErrors: 1 };
  let table: unknown[][];
  try { table = await readTable(f); } catch (e) { return { ok: false, errors: [{ row: 0, reason: e instanceof Error ? e.message : "檔案無法讀取" }], totalErrors: 1 }; }

  const errors: RowError[] = [];
  const header = (table[0] ?? []).slice(0, POS_HEADERS.length).map((x) => String(x ?? "").trim());
  if (POS_HEADERS.some((h, i) => header[i] !== h)) return { ok: false, errors: [{ row: 1, reason: `欄位標題不符，需依序為：${POS_HEADERS.join("、")}` }], totalErrors: 1 };
  const dataRows = table.slice(1);
  if (dataRows.length === 0) return { ok: false, errors: [{ row: 0, reason: "沒有資料列" }], totalErrors: 1 };
  if (dataRows.length > POS_MAX_ROWS) return { ok: false, errors: [{ row: 0, reason: `資料列數過多（上限 ${POS_MAX_ROWS} 列）` }], totalErrors: 1 };

  const [dist, customers, products] = await Promise.all([
    prisma.distributor.findUniqueOrThrow({ where: { id: ctx.distributorId }, select: { code: true } }),
    listOwnCustomers(ctx),
    prisma.product.findMany({ where: { isActive: true }, select: { id: true, model: true } }),
  ]);
  const byCustomer = new Map<string, string[]>();
  for (const c of customers) for (const n of [c.name, c.nameZh]) if (n) byCustomer.set(nk(n), [...new Set([...(byCustomer.get(nk(n)) ?? []), c.id])]);
  const byModel = new Map(products.map((p) => [nk(p.model), p.id]));

  const rows: ParsedRow[] = [];
  const add = (row: number, reason: string) => errors.push({ row, reason });
  dataRows.forEach((r, idx) => {
    const row = (r as unknown[] & { __row?: number }).__row ?? idx + 2;
    const [d, cust, model, q, dt] = [r[0], r[1], r[2], r[3], r[4]];
    const before = errors.length;
    if (String(d ?? "").trim().toLowerCase() !== dist.code.toLowerCase()) add(row, "Distributor 欄位必須等於您的代理商代碼");
    const cids = byCustomer.get(nk(String(cust ?? "")));
    if (!String(cust ?? "").trim()) add(row, "客戶名稱未填");
    else if (!cids) add(row, "客戶不存在或不屬於您的代理商（請先完成客戶報備）");
    else if (cids.length > 1) add(row, "客戶名稱對應到多個客戶，請改用完整名稱");
    const pid = byModel.get(nk(String(model ?? "")));
    if (!String(model ?? "").trim()) add(row, "產品型號未填"); else if (!pid) add(row, "產品型號不存在");
    const qq = parseQty(q); if (qq.error) add(row, qq.error);
    const dd = parseDate(dt); if (dd.error) add(row, dd.error);
    if (errors.length === before) rows.push({ customerId: cids![0], productId: pid!, qty: qq.qty!, saleDate: dd.date! });
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 200), totalErrors: errors.length };
  return { ok: true, rows };
}

/** 上傳回填：全部通過才入庫（單一交易） */
export async function importPosFile(ctx: PartnerCtx, f: { name: string; type: string; size: number; buffer: Buffer }) {
  const r = await parsePosFile(ctx, f);
  if (!r.ok) return r;
  const batchId = randomUUID();
  await prisma.posSale.createMany({ data: r.rows.map((x) => ({ ...x, distributorId: ctx.distributorId, submittedById: ctx.userId, source: "UPLOAD", batchId })) });
  await logAudit(ctx.userId, "CREATE", "PosSale", batchId, { rows: r.rows.length, file: f.name.slice(0, 120), via: "upload" }, ctx.distributorId);
  return { ok: true as const, count: r.rows.length };
}

const singleSchema = z.object({
  customerId: z.string({ error: "請選擇客戶" }).min(1, "請選擇客戶").max(40),
  productId: z.string({ error: "請選擇產品型號" }).min(1, "請選擇產品型號").max(40),
  qty: z.coerce.number({ error: "數量必須是數字" }).int("數量必須是正整數").min(1, "數量必須是正整數").max(100_000_000, "數量過大"),
  saleDate: z.string({ error: "請輸入銷售日期" }),
});

/** 單筆輸入：customerId 由 client 傳入，必須再以 { id, distributorId } 驗證屬於自己 */
export async function addPosSale(ctx: PartnerCtx, raw: unknown) {
  const v = singleSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  const date = parseDate(v.data.saleDate);
  if (date.error) throw new Error(date.error);
  const [c, p] = await Promise.all([
    prisma.customer.findFirst({ where: { id: v.data.customerId, distributorId: ctx.distributorId }, select: { id: true } }),
    prisma.product.findFirst({ where: { id: v.data.productId, isActive: true }, select: { id: true } }),
  ]);
  if (!c) throw new Error("客戶不存在或不屬於您的代理商");
  if (!p) throw new Error("產品型號不存在");
  const row = await prisma.posSale.create({
    data: { distributorId: ctx.distributorId, customerId: c.id, productId: p.id, qty: v.data.qty, saleDate: date.date!, submittedById: ctx.userId, source: "MANUAL" },
    select: { id: true },
  });
  await logAudit(ctx.userId, "CREATE", "PosSale", row.id, { qty: v.data.qty, via: "manual" }, ctx.distributorId);
}


/** 由預覽修正後的列寫入（伺服器端完整重驗） */
export async function parsePosRecords(ctx: PartnerCtx, records: { distributor?: string; customer: string; model: string; qty: string; saleDate: string }[]): Promise<PosParse> {
  if (!records.length) return { ok: false, errors: [{ row: 0, reason: "沒有資料列" }], totalErrors: 1 };
  if (records.length > POS_MAX_ROWS) return { ok: false, errors: [{ row: 0, reason: `資料列數過多（上限 ${POS_MAX_ROWS} 列）` }], totalErrors: 1 };
  const [dist, customers, products] = await Promise.all([
    prisma.distributor.findUniqueOrThrow({ where: { id: ctx.distributorId }, select: { code: true } }),
    listOwnCustomers(ctx),
    prisma.product.findMany({ where: { isActive: true }, select: { id: true, model: true } }),
  ]);
  const byCustomer = new Map<string, string[]>();
  for (const c of customers) for (const n of [c.name, c.nameZh]) if (n) byCustomer.set(nk(n), [...new Set([...(byCustomer.get(nk(n)) ?? []), c.id])]);
  const byModel = new Map(products.map((p) => [nk(p.model), p.id]));
  const errors: RowError[] = [];
  const rows: ParsedRow[] = [];
  const add = (row: number, reason: string) => errors.push({ row, reason });
  records.forEach((r, idx) => {
    const row = idx + 1;
    const before = errors.length;
    const d = (r.distributor ?? "").trim();
    if (d && d.toLowerCase() !== dist.code.toLowerCase()) add(row, "Distributor 欄位必須等於您的代理商代碼");
    const cids = byCustomer.get(nk(String(r.customer ?? "")));
    if (!String(r.customer ?? "").trim()) add(row, "客戶名稱未填");
    else if (!cids) add(row, "客戶不存在或不屬於您的代理商（請先完成客戶報備）");
    else if (cids.length > 1) add(row, "客戶名稱對應到多個客戶，請改用完整名稱");
    const pid = byModel.get(nk(String(r.model ?? "")));
    if (!String(r.model ?? "").trim()) add(row, "產品型號未填"); else if (!pid) add(row, "產品型號不存在");
    const qq = parseQty(r.qty); if (qq.error) add(row, qq.error);
    const dd = parseDate(r.saleDate); if (dd.error) add(row, dd.error);
    if (errors.length === before) rows.push({ customerId: cids![0], productId: pid!, qty: qq.qty!, saleDate: dd.date! });
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 200), totalErrors: errors.length };
  return { ok: true, rows };
}

export async function importPosRecords(ctx: PartnerCtx, records: { distributor?: string; customer: string; model: string; qty: string; saleDate: string }[]) {
  const r = await parsePosRecords(ctx, records);
  if (!r.ok) return r;
  const batchId = randomUUID();
  await prisma.posSale.createMany({ data: r.rows.map((x) => ({ ...x, distributorId: ctx.distributorId, submittedById: ctx.userId, source: "UPLOAD", batchId })) });
  await logAudit(ctx.userId, "CREATE", "PosSale", batchId, { rows: r.rows.length, via: "paste-or-preview" }, ctx.distributorId);
  return { ok: true as const, count: r.rows.length };
}

/** Excel 範本：POS 工作表含範例列（請刪除後再匯入）；另附說明、自己的客戶清單、型號清單 */
export async function buildPosTemplate(ctx: PartnerCtx): Promise<Buffer> {
  const [dist, customers, products] = await Promise.all([
    prisma.distributor.findUniqueOrThrow({ where: { id: ctx.distributorId }, select: { code: true, name: true } }),
    listOwnCustomers(ctx),
    prisma.product.findMany({ where: { isActive: true }, orderBy: { model: "asc" }, select: { model: true, family: true } }),
  ]);
  const wb = new ExcelJS.Workbook();
  wb.creator = "業務 CRM 示範站";
  const ws = wb.addWorksheet("POS");
  ws.addRow([...POS_HEADERS]).font = { bold: true };
  ws.addRow([dist.code, "Example Audio Ltd（範例，請刪除）", "ZQ1101", 100, "2026-01-15"]);
  ws.addRow([dist.code, "Demo Consumer Inc（範例，請刪除）", "ZQ6100", 50, "2026-01-20"]);
  ws.columns = [{ width: 16 }, { width: 36 }, { width: 18 }, { width: 10 }, { width: 14 }];
  ws.getColumn(5).numFmt = "yyyy-mm-dd";
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const help = wb.addWorksheet("說明");
  [
    ["POS 回填範本說明"], [""],
    [`Distributor 欄請填您的代理商代碼：${dist.code}`], ["客戶名稱：請填「客戶清單」工作表中的名稱（需已完成客戶報備並核准）"], ["產品型號：請填「型號清單」工作表中的型號"],
    ["數量：正整數"], ["銷售日期：YYYY-MM-DD（不可晚於今天）"], ["「資料填寫」前兩列為範例，匯入前請刪除。可先在畫面上預覽並修正錯列，不必因單列錯誤整檔退回。"], ["請勿更動 POS 工作表的標題列。"],
  ].forEach((r) => help.addRow(r));
  help.getColumn(1).width = 90;
  const cs = wb.addWorksheet("客戶清單");
  cs.addRow(["客戶名稱（英文）", "客戶名稱（中文）"]).font = { bold: true };
  customers.forEach((c) => cs.addRow([c.name, c.nameZh ?? ""]));
  cs.getColumn(1).width = 40; cs.getColumn(2).width = 30;
  const ps = wb.addWorksheet("型號清單");
  ps.addRow(["產品型號", "系列"]).font = { bold: true };
  products.forEach((p) => ps.addRow([p.model, p.family]));
  ps.getColumn(1).width = 20; ps.getColumn(2).width = 20;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
