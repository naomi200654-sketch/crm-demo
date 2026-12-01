/**
 * 表格讀取：CSV（papaparse）與 .xlsx（exceljs）。回傳每個工作表的原始儲存格（保留數字/日期型別）。
 * 舊式 .xls 不支援（請另存為 .xlsx 或 CSV）。
 */
import JSZip from "jszip";
import ExcelJS from "exceljs";
import Papa from "papaparse";

export type Cell = string | number | boolean | Date | null;
export type Sheet = { name: string; rows: Cell[][] };
export type Workbook = { fileName: string; format: "csv" | "xlsx"; sheets: Sheet[] };

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export function cellToString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return formatDateTime(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if ("result" in o) return cellToString(o.result);
    if ("text" in o) return cellToString(o.text);
    if ("error" in o) return "";
    return "";
  }
  return String(v).replace(/\r\n/g, "\n").trim();
}
function pad(n: number) { return String(n).padStart(2, "0"); }
export function formatDateTime(d: Date): string {
  const base = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const t = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return t === "00:00:00" ? base : `${base} ${t}`;
}
function normalizeCell(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "object") { const s = cellToString(v); return s === "" ? null : s; }
  const s = String(v).replace(/\r\n/g, "\n").trim();
  return s === "" ? null : s;
}

function decodeText(buf: Buffer): string {
  let b = buf;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { /* 非 UTF-8 */ }
  for (const enc of ["big5", "gbk"]) { try { return new TextDecoder(enc, { fatal: true }).decode(b); } catch { /* try next */ } }
  return b.toString("utf8");
}

export function parseCsvBuffer(fileName: string, buf: Buffer): Workbook {
  const text = decodeText(buf);
  const r = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  const rows = (r.data as string[][]).map((row) => row.map((c) => normalizeCell(c)));
  return { fileName, format: "csv", sheets: [{ name: "CSV", rows }] };
}

/** 移除圖片／繪圖部件（exceljs 讀取含名片圖片的活頁簿會失敗：reading 'anchors'），只保留儲存格資料 */
async function stripDrawings(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/(drawings|media)\//.test(name)) zip.remove(name);
    else if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) zip.file(name, (await zip.file(name)!.async("string")).replace(/<(drawing|legacyDrawing|picture)\b[^>]*\/>/g, ""));
    else if (/^xl\/worksheets\/_rels\/.+\.rels$/.test(name)) zip.file(name, (await zip.file(name)!.async("string")).replace(/<Relationship\b[^>]*\/(drawing|vmlDrawing|image)"[^>]*\/>/g, ""));
    else if (name === "[Content_Types].xml") zip.file(name, (await zip.file(name)!.async("string")).replace(/<Override\b[^>]*PartName="\/xl\/drawings\/[^"]*"[^>]*\/>/g, ""));
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

export async function parseXlsxBuffer(fileName: string, buf: Buffer): Promise<Workbook> {
  let wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); }
  catch { wb = new ExcelJS.Workbook(); await wb.xlsx.load((await stripDrawings(buf)) as unknown as ArrayBuffer); }
  const sheets: Sheet[] = [];
  for (const ws of wb.worksheets) {
    const rows: Cell[][] = [];
    const maxCol = Math.min(ws.columnCount || 0, 200);
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const arr: Cell[] = [];
      for (let c = 1; c <= maxCol; c++) arr.push(normalizeCell(row.getCell(c).value));
      rows[n - 1] = arr;
    });
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets.push({ name: ws.name, rows });
  }
  return { fileName, format: "xlsx", sheets };
}

export async function parseWorkbook(fileName: string, buf: Buffer): Promise<Workbook> {
  if (buf.length > MAX_IMPORT_BYTES) throw new Error("檔案超過 10MB");
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    if (!(buf[0] === 0x50 && buf[1] === 0x4b)) throw new Error("檔案內容不是有效的 .xlsx（ZIP）格式");
    return parseXlsxBuffer(fileName, buf);
  }
  if (lower.endsWith(".xls")) throw new Error("不支援舊式 .xls，請另存為 .xlsx 或 CSV");
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) return parseCsvBuffer(fileName, buf);
  throw new Error("只接受 .csv 或 .xlsx 檔案");
}

/** 自動判斷標題列：前 30 列中，非空文字儲存格最多（至少 2 個）的第一列（1-based） */
export function detectHeaderRow(rows: Cell[][]): number {
  let best = 1, bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = rows[i] ?? [];
    const texts = r.filter((c) => typeof c === "string" && c.length < 60).length;
    if (texts > bestScore + 0) { best = i + 1; bestScore = texts; if (bestScore >= 6 && texts === r.filter((c) => c !== null).length) break; }
  }
  return best;
}

/** 合併雙列表頭（群組列 + 子欄列）：相同或子欄空白用第一列；否則「群組 子欄」 */
export function combineHeaders(a: Cell[], b: Cell[]): string[] {
  const n = Math.max(a.length, b.length);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = cellToString(a[i]).replace(/\s+/g, " ").trim(), y = cellToString(b[i]).replace(/\s+/g, " ").trim();
    out.push(!y || x === y ? x : !x ? y : `${x} ${y}`);
  }
  return out;
}

export type Records = { headers: string[]; rows: { rowNo: number; cells: Cell[] }[] };
/** 取出標題與資料列（rowNo = 檔案內 1-based 列號）；空白列略過 */
export function toRecords(sheet: Sheet, headerRow: number, headerRows = 1): Records {
  const first = sheet.rows[headerRow - 1] ?? [];
  const h = headerRows === 2
    ? combineHeaders(first, sheet.rows[headerRow] ?? [])
    : first.map((c) => cellToString(c).replace(/^\s+|\s+$/g, ""));
  const rows: { rowNo: number; cells: Cell[] }[] = [];
  for (let i = headerRow - 1 + headerRows; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i] ?? [];
    if (cells.every((c) => c === null || cellToString(c) === "")) continue;
    rows.push({ rowNo: i + 1, cells });
  }
  return { headers: h, rows };
}
