/**
 * 匯入總管：檔案 → 工作表／標題列判斷 → 欄位自動對應（可覆寫）→ 各實體匯入器（dry-run 或實際寫入）。
 * 不依賴 Next（CLI scripts/import.ts、/admin/import server action、測試共用）。
 * 實際寫入時建立 ImportBatch 並寫一筆 AuditLog（action=IMPORT）。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { CUSTOMER_FIELDS, DISTRIBUTOR_FIELDS, DTS_FIELDS, FORMS_FIELDS, NAMECARD_FIELDS, PB_FIELDS, POS_FIELDS, SPO_FIELDS, autoMap, headerKey, type Catalog } from "./headers";
import { cellToString, parseWorkbook, toRecords, type Records, type Sheet, type Workbook } from "./table";
import { runCustomers } from "./customers";
import { runContacts } from "./contacts";
import { runDistributors } from "./distributors";
import { runPriceBook } from "./pricebook";
import { runSpo } from "./spo";
import { runDts } from "./dts";
import { runPos } from "./pos";
import { runAlias } from "./alias";
import { emit } from "../hooks/events";

type Runner = (db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx) => Promise<ImportReport>;
export type ImportType = "customers" | "contacts" | "distributors" | "pricebook" | "spo" | "dts" | "pos" | "alias";
export const IMPORT_TYPES: Record<ImportType, { label: string; catalogs: Catalog[]; run?: Runner; twoRowHeader?: boolean; dryRunOnly?: boolean }> = {
  customers: { label: "代理商客戶名單／註冊表", catalogs: [FORMS_FIELDS, CUSTOMER_FIELDS], run: runCustomers },
  contacts: { label: "名片／聯絡人", catalogs: [NAMECARD_FIELDS], run: runContacts },
  distributors: { label: "代理商主檔", catalogs: [DISTRIBUTOR_FIELDS], run: runDistributors },
  pricebook: { label: "Price Book（價格書）", catalogs: [PB_FIELDS], run: runPriceBook, twoRowHeader: true },
  spo: { label: "SPO 特價", catalogs: [SPO_FIELDS], run: runSpo },
  dts: { label: "DTS（Design Tracking）", catalogs: [DTS_FIELDS], run: runDts, twoRowHeader: true, dryRunOnly: true },
  pos: { label: "POS 銷售", catalogs: [POS_FIELDS], run: runPos, dryRunOnly: true },
  alias: { label: "SM 對照表（別名）", catalogs: [] },
};
export const isImportType = (t: string): t is ImportType => t in IMPORT_TYPES;

/** 依檔名判斷實體 */
export function guessType(fileName: string): ImportType | null {
  const f = fileName.toLowerCase();
  if (/sm對照|sm_?mapping|^sm[_ ]/i.test(fileName)) return "alias";
  if (/price[\s_-]?book|^pb[_ ]|price_book/.test(f)) return "pricebook";
  if (/spo/.test(f)) return "spo";
  if (/^dts|[_ ]dts/.test(f)) return "dts";
  if (/^pos|[_ ]pos/.test(f)) return "pos";
  if (/namecard|name card|contacts?|名片|vcf/.test(f)) return "contacts";
  if (/distributor|代理商主檔/.test(f)) return "distributors";
  if (/customer|客戶名單|註冊表/.test(f)) return "customers";
  return null;
}

export type Layout = { sheet: string; headerRow: number; headerRows: 1 | 2; headers: string[]; map: Record<number, string>; unmapped: number[]; score: number };

function layoutFor(sheet: Sheet, catalogs: Catalog[], headerRow: number, headerRows: 1 | 2, override?: Record<string, string>): Layout {
  const rec = toRecords({ name: sheet.name, rows: sheet.rows.slice(0, headerRow + headerRows) }, headerRow, headerRows);
  const { map, unmapped } = autoMap(rec.headers, catalogs, override);
  return { sheet: sheet.name, headerRow, headerRows, headers: rec.headers, map, unmapped, score: Object.keys(map).length };
}

/** 找最佳工作表、標題列（1–40）與表頭列數（1 或雙列） */
export function detectLayout(wb: Workbook, type: ImportType, opts: { sheet?: string; headerRow?: number; headerRows?: 1 | 2; override?: Record<string, string> } = {}): Layout | null {
  const def = IMPORT_TYPES[type];
  const sheets = opts.sheet ? wb.sheets.filter((s) => s.name.trim() === opts.sheet!.trim()) : wb.sheets;
  let best: Layout | null = null;
  for (const sh of sheets) {
    const rowsToTry = opts.headerRow ? [opts.headerRow] : Array.from({ length: Math.min(40, sh.rows.length) }, (_, i) => i + 1);
    const hrs: (1 | 2)[] = opts.headerRows ? [opts.headerRows] : def.twoRowHeader ? [1, 2] : [1];
    for (const hr of rowsToTry) for (const n of hrs) {
      const l = layoutFor(sh, def.catalogs, hr, n, opts.override);
      if (!best || l.score > best.score) best = l;
    }
  }
  return best;
}

export type RunOptions = {
  type?: ImportType | null;
  sheet?: string;
  headerRow?: number;
  headerRows?: 1 | 2;
  override?: Record<string, string>;
  /** DTS／POS 預設只做 dry-run；經使用者核准後才可傳 true 實際寫入（目前只有 CLI --write-dts-pos 會用） */
  allowRestrictedWrite?: boolean;
  ctx: Omit<ImportCtx, "fileName" | "sheetName" | "preamble" | "batchId">;
};
export type RunResult = { type: ImportType; sheets: { name: string; rows: number }[]; layout: Layout | null; report: ImportReport; records?: Records };

export async function runImportBuffer(db: Db, fileName: string, buf: Buffer, opts: RunOptions): Promise<RunResult> {
  const wb = await parseWorkbook(fileName, buf);
  return runImportWorkbook(db, wb, opts);
}

export async function runImportWorkbook(db: Db, wb: Workbook, opts: RunOptions): Promise<RunResult> {
  const type = opts.type ?? guessType(wb.fileName);
  if (!type) throw new Error(`無法由檔名「${wb.fileName}」判斷匯入類型，請指定類型`);
  const def = IMPORT_TYPES[type];
  const sheets = wb.sheets.map((s) => ({ name: s.name, rows: s.rows.length }));
  const restricted = !!def.dryRunOnly && !opts.allowRestrictedWrite;
  const dryRun = opts.ctx.dryRun || restricted;
  let batchId: string | null = null;
  if (!dryRun) batchId = (await db.importBatch.create({ data: { kind: type, fileName: wb.fileName, dryRun: false, createdById: opts.ctx.actorId } })).id;
  const base: ImportCtx = { ...opts.ctx, dryRun, fileName: wb.fileName, batchId };

  let layout: Layout | null = null;
  let report: ImportReport;
  let records: Records | undefined;
  if (type === "alias") {
    report = await runAlias(db, wb, base);
  } else {
    layout = detectLayout(wb, type, opts);
    if (!layout || layout.score < 2) throw new Error("找不到可辨識的標題列（請確認工作表與標題列，或手動指定）");
    const sheet = wb.sheets.find((s) => s.name === layout!.sheet)!;
    const rec = toRecords(sheet, layout.headerRow, layout.headerRows);
    records = rec;
    const preamble = sheet.rows.slice(0, layout.headerRow - 1).map((r) => r.map(cellToString).filter(Boolean).join(" ")).join("\n");
    report = await def.run!(db, rec, layout.map, { ...base, sheetName: sheet.name, preamble });
    report.sheet = sheet.name;
    report.headerRow = layout.headerRow;
    report.mapping = layout.headers.map((h, i) => ({ index: i, header: h, field: layout!.map[i] ?? null, label: layout!.map[i] ? labelOf(def.catalogs, layout!.map[i]) : undefined })).filter((m) => m.header);
    report.unmapped = layout.unmapped.map((i) => layout!.headers[i]).filter(Boolean);
  }
  if (restricted && !opts.ctx.dryRun) report.warnings.unshift(`${def.label} 目前只提供 dry-run 預覽，未寫入資料庫`);
  if (batchId) {
    await db.importBatch.update({ where: { id: batchId }, data: { report: JSON.stringify(summarize(report)) } });
    await db.auditLog.create({ data: { userId: opts.ctx.actorId, action: "IMPORT", tableName: "ImportBatch", recordId: batchId, detail: JSON.stringify({ type, file: wb.fileName, created: report.created, updated: report.updated, skipped: report.skipped, errors: report.errors.length }).slice(0, 4000) } });
    await emit({ type: "importApplied", batchId, kind: type, userId: opts.ctx.actorId });
  }
  return { type, sheets, layout, report, records };
}

const labelOf = (cats: Catalog[], f: string) => cats.find((c) => c[f])?.[f].label ?? f;
export function summarize(r: ImportReport) {
  return { type: r.type, dryRun: r.dryRun, fileName: r.fileName, sheet: r.sheet, rows: r.rows, created: r.created, updated: r.updated, skipped: r.skipped, possibleDuplicate: r.possibleDuplicate, conflicts: r.conflicts.length, droppedEmails: r.droppedEmails, emails: r.emails, errors: r.errors.length, extra: r.extra };
}

/** 範本（CSV 標頭列）：各類型欄位的中文標籤 */
export function templateCsv(type: ImportType): string {
  const def = IMPORT_TYPES[type];
  const cats = type === "customers" ? [CUSTOMER_FIELDS] : def.catalogs;
  // 範本標頭：標籤本身可被自動對應就用標籤，否則用第一個別名（確保上傳範本可直接對應）
  const cols = cats.flatMap((c) => Object.values(c).map((d) => { const k = headerKey(d.label); return d.aliases.includes(k) || d.patterns?.some((re) => re.test(k)) || !d.aliases[0] ? d.label : d.aliases[0]; }));
  if (type === "alias") return "正名,別名（以／分隔）,類型,備註,確認來源\n";
  return "\uFEFF" + cols.map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",") + "\n";
}
