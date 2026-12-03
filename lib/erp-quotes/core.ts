import { roundUnitPrice } from "@/lib/format";

/** 報價單類型：SPO 為專案特價，PB 為標準價目表 */
export type QuoteKind = "SPO" | "PB";
/** 單列原始欄位資料（表頭名稱 -> 儲存格文字） */
export type RawRow = Record<string, string>;
/** 解析並驗證後的報價單明細 */
export type ParsedQuote = {
  quoteNo: string; kind: QuoteKind; distributorCode: string | null; customerName: string | null;
  productModel: string; unitPrice: number; currency: "USD"; createdDate: Date; expiryDate: Date; rowNo: number;
};
/** 匯入列驗證錯誤 */
export type RowError = { rowNo: number; reason: string };
/** 重複／被取代報價單報告項目 */
export type DupReport = { key: string; kept: ParsedQuote; dropped: ParsedQuote[]; reason: "SAME_QUOTE_LINE" | "SUPERSEDED" }[];
/** 系統內可用於比對訂單的報價單候選資料 */
export type QuoteCandidate = {
  id: string; quoteNo: string; kind: QuoteKind; distributorId: string | null; customerId: string | null;
  productId: string; unitPrice: number; createdDate: Date; expiryDate: Date;
};

type ColumnKey = keyof Omit<ParsedQuote, "rowNo">;

/** ERP 報價單匯入欄位定義與中英文別名 */
export const ERP_QUOTE_COLUMNS: { key: ColumnKey; label: string; aliases: string[]; required: boolean }[] = [
  { key: "quoteNo", label: "報價單號", aliases: ["報價單號", "quote no", "quoteno", "單號", "報價單", "quote number"], required: true },
  { key: "kind", label: "類型 SPO/PB", aliases: ["類型", "kind", "單別", "報價類型", "type"], required: false },
  { key: "distributorCode", label: "代理商代號", aliases: ["代理商", "代理商代號", "distributor", "distributor code", "dist", "經銷商"], required: false },
  { key: "customerName", label: "終端客戶", aliases: ["終端客戶", "end customer", "customer", "客戶", "客戶名稱"], required: false },
  { key: "productModel", label: "料號/品名", aliases: ["料號", "品名", "part number", "pn", "model", "品號", "產品型號", "part no", "product model"], required: true },
  { key: "unitPrice", label: "單價 USD", aliases: ["單價", "unit price", "price", "報價單價", "單價usd", "單價(usd)"], required: true },
  { key: "currency", label: "幣別", aliases: ["幣別", "currency", "curr"], required: false },
  { key: "createdDate", label: "建立日期", aliases: ["建立日期", "報價日期", "created", "date", "created date", "quote date", "單據日期"], required: true },
  { key: "expiryDate", label: "到期日期", aliases: ["到期日", "到期日期", "expiry", "valid to", "expiry date", "有效期限", "有效日期"], required: false },
];

const TAIPEI_OFFSET_MS = 8 * 3_600_000, DAY_MS = 86_400_000, MAX_DATA_ROWS = 20_000;

/** 依台北時區 (UTC+8) 00:00 建立日曆日期 */
export function taipeiDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d) - TAIPEI_OFFSET_MS);
}
/** 取得台北時區日曆日序號（用於純日期比較） */
function taipeiDay(date: Date): number {
  return Math.floor((date.getTime() + TAIPEI_OFFSET_MS) / DAY_MS);
}
/** 預設到期日：建立日期加 3 個日曆年（閏日 2/29 收斂至 2/28） */
export function defaultExpiry(created: Date): Date {
  const s = new Date(created.getTime() + TAIPEI_OFFSET_MS);
  const y = s.getUTCFullYear() + 3, m = s.getUTCMonth() + 1;
  return taipeiDate(y, m, Math.min(s.getUTCDate(), new Date(Date.UTC(y, m, 0)).getUTCDate()));
}

/** 正規化表頭：移除 BOM、NFKC、小寫並去除空白／底線／連字號 */
function normalizeHeader(raw: string): string {
  return raw.replace(/^\uFEFF/, "").normalize("NFKC").toLowerCase().replace(/[\s_-]+/g, "");
}
const HEADER_ALIAS_MAP: ReadonlyMap<string, ColumnKey> = (() => {
  const m = new Map<string, ColumnKey>();
  for (const col of ERP_QUOTE_COLUMNS) {
    m.set(normalizeHeader(col.key), col.key);
    for (const alias of col.aliases) m.set(normalizeHeader(alias), col.key);
  }
  return m;
})();

/** 將原始表頭陣列對應至系統欄位索引，並回報缺少的必填欄位 */
export function mapHeaders(headers: string[]): { map: Record<string, number>; missing: string[] } {
  const map: Record<string, number> = {};
  for (let i = 0; i < headers.length; i++) {
    const key = HEADER_ALIAS_MAP.get(normalizeHeader(headers[i] ?? ""));
    if (key && !(key in map)) map[key] = i;
  }
  const missing = ERP_QUOTE_COLUMNS.filter((c) => c.required && !(c.key in map)).map((c) => c.key);
  return { map, missing };
}

/** 驗證並建立合法的台北日曆日期 */
function makeValidTaipeiDate(y: number, m: number, d: number): Date | null {
  if (y < 1900 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? taipeiDate(y, m, d) : null;
}

/** 解析日期文字：支援 YYYY-MM-DD、YYYY/MM/DD、YYYYMMDD 與 Excel 序號 */
function parseDateCell(raw: string): Date | null {
  const s = raw.normalize("NFKC").trim();
  if (!s) return null;
  const sep = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (sep) return makeValidTaipeiDate(Number(sep[1]), Number(sep[2]), Number(sep[3]));
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (compact) return makeValidTaipeiDate(Number(compact[1]), Number(compact[2]), Number(compact[3]));
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial >= 1 && serial <= 2_958_465 && serial !== 60) {
      const base = serial >= 60 ? Date.UTC(1899, 11, 30) : Date.UTC(1899, 11, 31);
      const dt = new Date(base + serial * DAY_MS);
      return makeValidTaipeiDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }
  return null;
}

/** 解析單價文字（接受 US$、USD、$ 與千分位逗號），須 > 0 並四捨五入至小數第 2 位 */
function parsePriceCell(raw: string): number | null {
  const cleaned = raw.normalize("NFKC").trim().replace(/^(?:US\$|USD|\$)\s*/i, "");
  if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const rounded = roundUnitPrice(n);
  return rounded > 0 ? rounded : null;
}

/** 解析或推斷報價單類型（2101 -> SPO、2110 -> PB、有終端客戶 -> SPO，其餘 -> PB） */
function resolveKind(rawKind: string, quoteNo: string, customerName: string | null): QuoteKind | null {
  const k = rawKind.normalize("NFKC").trim().toUpperCase();
  if (k) return k === "SPO" || k === "2101" ? "SPO" : k === "PB" || k === "2110" ? "PB" : null;
  if (quoteNo.startsWith("2101")) return "SPO";
  if (quoteNo.startsWith("2110")) return "PB";
  return customerName ? "SPO" : "PB";
}

/** 解析 ERP 報價單二維表格（第 0 列為表頭，資料列自第 2 列起算，最多 20000 列） */
export function parseQuoteRows(
  rows: string[][],
  _opts?: { today?: Date },
): { quotes: ParsedQuote[]; errors: RowError[] } {
  if (rows.length === 0) return { quotes: [], errors: [{ rowNo: 1, reason: "缺少表頭列" }] };
  const { map, missing } = mapHeaders(rows[0] ?? []);
  if (missing.length > 0) return { quotes: [], errors: [{ rowNo: 1, reason: `缺少必要欄位：${missing.join(", ")}` }] };

  const cell = (row: string[], key: ColumnKey): string => {
    const idx = map[key];
    return idx === undefined ? "" : (row[idx] ?? "");
  };
  const quotes: ParsedQuote[] = [];
  const errors: RowError[] = [];
  let dataCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => (c ?? "").trim() === "")) continue;
    if (++dataCount > MAX_DATA_ROWS) {
      return { quotes: [], errors: [{ rowNo: 1, reason: `資料列數超過上限 ${MAX_DATA_ROWS} 列` }] };
    }

    const rowNo = i + 1;
    const reasons: string[] = [];
    const quoteNo = cell(row, "quoteNo").trim();
    if (!quoteNo) reasons.push("報價單號為必填");
    else if (quoteNo.length > 40) reasons.push("報價單號長度不可超過 40 字元");

    const productModel = cell(row, "productModel").normalize("NFKC").trim().toUpperCase();
    if (!productModel) reasons.push("料號/品名為必填");

    const unitPrice = parsePriceCell(cell(row, "unitPrice"));
    if (unitPrice === null) reasons.push("單價須為大於 0 的數值");

    const currencyRaw = cell(row, "currency").normalize("NFKC").trim().toUpperCase();
    if (currencyRaw && currencyRaw !== "USD") reasons.push("僅接受 USD");

    const createdDate = parseDateCell(cell(row, "createdDate"));
    if (!createdDate) reasons.push("建立日期格式無效或缺失");

    const expiryRaw = cell(row, "expiryDate").trim();
    let expiryDate: Date | null = null;
    if (expiryRaw) {
      expiryDate = parseDateCell(expiryRaw);
      if (!expiryDate) reasons.push("到期日期格式無效");
      else if (createdDate && taipeiDay(expiryDate) < taipeiDay(createdDate)) reasons.push("到期日期不可早於建立日期");
    } else if (createdDate) {
      expiryDate = defaultExpiry(createdDate);
    }

    const distributorCode = cell(row, "distributorCode").normalize("NFKC").trim().toUpperCase() || null;
    const customerName = cell(row, "customerName").trim() || null;
    const kind = resolveKind(cell(row, "kind"), quoteNo, customerName);
    if (!kind) reasons.push("報價類型無效（僅接受 SPO 或 PB）");

    if (reasons.length > 0 || !createdDate || !expiryDate || unitPrice === null || !kind) {
      errors.push({ rowNo, reason: reasons.join("；") });
      continue;
    }
    quotes.push({
      quoteNo, kind, distributorCode, customerName, productModel,
      unitPrice, currency: "USD", createdDate, expiryDate, rowNo,
    });
  }
  return { quotes, errors };
}

/** 正規化客戶名稱：NFKC、小寫、去除常見公司後綴、空白與標點符號 */
export function normalizeCustomerName(name: string | null | undefined): string {
  if (!name) return "";
  let s = name.normalize("NFKC").toLowerCase().trim();
  const suffixRe =
    /(?:[\s\p{P}]*(?:股份有限公司|有限公司|公司)|(?:[\s,.\-]+(?:co\.?\s*,?\s*ltd\.?|limited|ltd\.?|incorporated|inc\.?|corporation|corp\.?|llc)|co\.?\s*,\s*ltd\.?))[\s\p{P}]*$/u;
  let prev = "";
  while (s !== prev) {
    prev = s;
    s = s.replace(suffixRe, "").trim();
  }
  return s.replace(/[\s\p{P}]+/gu, "");
}

/** 依鍵值分組並以比較函式挑選唯一保留項目，其餘記入重複報告 */
function dedupeByGroup(
  items: ParsedQuote[],
  keyFn: (q: ParsedQuote) => string,
  compare: (a: ParsedQuote, b: ParsedQuote) => number,
  reason: "SAME_QUOTE_LINE" | "SUPERSEDED",
  report: DupReport,
): ParsedQuote[] {
  const groups = new Map<string, ParsedQuote[]>();
  for (const q of items) {
    const k = keyFn(q);
    const list = groups.get(k);
    if (list) list.push(q);
    else groups.set(k, [q]);
  }
  const kept: ParsedQuote[] = [];
  for (const [key, group] of groups) {
    if (group.length === 1) {
      kept.push(group[0]!);
      continue;
    }
    let best = 0;
    for (let i = 1; i < group.length; i++) if (compare(group[i]!, group[best]!) >= 0) best = i;
    const winner = group[best]!;
    kept.push(winner);
    report.push({ key, kept: winner, dropped: group.filter((_, i) => i !== best), reason });
  }
  return kept;
}

/** 兩階段去重：1) 同報價單同明細取最後一列；2) 同配對鍵值保留最新報價單，其餘列為 SUPERSEDED */
export function dedupeQuotes(quotes: ParsedQuote[]): { kept: ParsedQuote[]; report: DupReport } {
  const report: DupReport = [];
  const stage1 = dedupeByGroup(
    quotes,
    (q) => `${q.quoteNo}|${q.productModel}|${normalizeCustomerName(q.customerName)}|${q.distributorCode ?? ""}`,
    (a, b) => a.rowNo - b.rowNo,
    "SAME_QUOTE_LINE",
    report,
  );
  const kept = dedupeByGroup(
    stage1,
    (q) => `${q.kind}|${q.distributorCode ?? ""}|${normalizeCustomerName(q.customerName)}|${q.productModel}`,
    (a, b) =>
      taipeiDay(a.createdDate) - taipeiDay(b.createdDate) ||
      (a.quoteNo === b.quoteNo ? 0 : a.quoteNo > b.quoteNo ? 1 : -1) ||
      a.rowNo - b.rowNo,
    "SUPERSEDED",
    report,
  );
  return { kept, report };
}

/** 篩選建立日期嚴格大於水位線的報價單（供每日增量匯入；watermark 為 null 時全部回傳） */
export function filterNewerThan(quotes: ParsedQuote[], watermark: Date | null): ParsedQuote[] {
  if (watermark === null) return [...quotes];
  const wmDay = taipeiDay(watermark);
  return quotes.filter((q) => taipeiDay(q.createdDate) > wmDay);
}

/** 為訂單明細自動比對有效報價單：優先 SPO，其次 PB（專屬代理商優於通用），同層依單價相符再依最新建立日 */
export function matchQuote(
  q: { distributorId: string; customerId: string | null; productId: string; unitPrice?: number | null; date: Date },
  cands: QuoteCandidate[],
): { quote: QuoteCandidate | null; how: "SPO" | "PB" | "NONE" } {
  const targetDay = taipeiDay(q.date);
  const targetPrice =
    q.unitPrice !== null && q.unitPrice !== undefined && Number.isFinite(q.unitPrice) ? roundUnitPrice(q.unitPrice) : null;

  const cmpPriceDate = (a: QuoteCandidate, b: QuoteCandidate): number => {
    const pa = targetPrice !== null && roundUnitPrice(a.unitPrice) === targetPrice ? 1 : 0;
    const pb = targetPrice !== null && roundUnitPrice(b.unitPrice) === targetPrice ? 1 : 0;
    return pb - pa || taipeiDay(b.createdDate) - taipeiDay(a.createdDate) || (b.quoteNo === a.quoteNo ? 0 : b.quoteNo > a.quoteNo ? 1 : -1);
  };

  const valid = cands.filter(
    (c) => c.productId === q.productId && taipeiDay(c.createdDate) <= targetDay && targetDay <= taipeiDay(c.expiryDate),
  );

  // 優先比對 SPO（須具備非空 customerId）
  if (q.customerId !== null) {
    const spo = valid.filter((c) => c.kind === "SPO" && c.distributorId === q.distributorId && c.customerId === q.customerId);
    if (spo.length > 0) return { quote: spo.sort(cmpPriceDate)[0]!, how: "SPO" };
  }

  // 次之比對 PB（專屬代理商優於通用 null）
  const pb = valid.filter((c) => c.kind === "PB" && (c.distributorId === q.distributorId || c.distributorId === null));
  if (pb.length > 0) {
    pb.sort((a, b) => (b.distributorId === q.distributorId ? 1 : 0) - (a.distributorId === q.distributorId ? 1 : 0) || cmpPriceDate(a, b));
    return { quote: pb[0]!, how: "PB" };
  }
  return { quote: null, how: "NONE" };
}
