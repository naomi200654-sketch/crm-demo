/**
 * 匯入器共用型別與工具（不依賴 Next；CLI、server action、測試皆可使用）。
 * 所有匯入器：run(db, records, map, ctx) → ImportReport。dryRun 時只讀不寫。
 */
import type { PrismaClient } from "@prisma/client";
import { cellToString, type Cell, type Records } from "./table";
export { combineHeaders } from "./table";
import { normalizeName, parseNumber, type EmailDecision } from "./normalize";

export type Db = PrismaClient;
export type ImportCtx = {
  actorId: string;
  dryRun: boolean;
  includeWorkEmail: boolean;
  currency: "USD" | "TWD";
  fx: number; // TWD→USD 預算匯率
  fileName: string;
  distributorCode?: string | null; // 指定代理商（檔名無法判斷時）
  batchId?: string | null;
  /** 價格表：生效日覆寫（YYYY-MM-DD） */
  effectiveDate?: string | null;
  sheetName?: string;
  /** 標題列以上的文字（價格書生效日等） */
  preamble?: string;
};
export type PreviewRow = { rowNo: number; action: "create" | "update" | "skip" | "conflict" | "error"; summary: string; warnings: string[] };
export type EmailCounts = { none: number; personalDropped: number; workSkipped: number; workKept: number; invalid: number };
export type ImportReport = {
  type: string;
  dryRun: boolean;
  fileName: string;
  sheet?: string;
  headerRow?: number;
  rows: number;
  created: number;
  updated: number;
  skipped: number;
  possibleDuplicate: number;
  conflicts: { row: number; name: string; existing: string; note: string }[];
  duplicates: { row: number; name: string; similarTo: string; score: number }[];
  droppedEmails: number; // 個人信箱丟棄數
  emails: EmailCounts;
  extra: Record<string, number>;
  mapping: { index: number; header: string; field: string | null; label?: string }[];
  unmapped: string[];
  warnings: string[];
  errors: { row: number; reason: string }[];
  preview: PreviewRow[];
  /** 全部列的處理結果（供輸出略過／錯誤清單；最多 20000 列） */
  log: PreviewRow[];
};

export const emptyEmails = (): EmailCounts => ({ none: 0, personalDropped: 0, workSkipped: 0, workKept: 0, invalid: 0 });
export function newReport(type: string, ctx: ImportCtx, rows = 0): ImportReport {
  return { type, dryRun: ctx.dryRun, fileName: ctx.fileName, rows, created: 0, updated: 0, skipped: 0, possibleDuplicate: 0, conflicts: [], duplicates: [], droppedEmails: 0, emails: emptyEmails(), extra: {}, mapping: [], unmapped: [], warnings: [], errors: [], preview: [], log: [] };
}
export function countEmail(rep: ImportReport, d: EmailDecision) {
  const k = ({ none: "none", personal: "personalDropped", work_skipped: "workSkipped", work_kept: "workKept", invalid: "invalid" } as const)[d.kind];
  rep.emails[k]++;
  if (d.kind === "personal") rep.droppedEmails++;
}
export const bump = (rep: ImportReport, key: string, n = 1) => { rep.extra[key] = (rep.extra[key] ?? 0) + n; };
export function addRow(rep: ImportReport, rowNo: number, action: PreviewRow["action"], summary: string, warnings: string[] = []) {
  if (action === "create") rep.created++; else if (action === "update") rep.updated++; else if (action === "skip") rep.skipped++;
  if (action === "error") rep.errors.push({ row: rowNo, reason: summary });
  if (rep.preview.length < 20) rep.preview.push({ rowNo, action, summary, warnings });
  if (rep.log.length < 20000) rep.log.push({ rowNo, action, summary, warnings });
  for (const w of warnings) if (rep.warnings.length < 200 && !rep.warnings.includes(`第 ${rowNo} 列：${w}`)) rep.warnings.push(`第 ${rowNo} 列：${w}`);
}

/** 單列取值（依欄位對應），回傳字串（空白合併）與原始儲存格 */
export function makeGetter(map: Record<number, string>) {
  const byField = new Map<string, number>();
  for (const [i, f] of Object.entries(map)) if (!byField.has(f)) byField.set(f, +i);
  return {
    has: (f: string) => byField.has(f),
    raw: (cells: Cell[], f: string): Cell => (byField.has(f) ? (cells[byField.get(f)!] ?? null) : null),
    str: (cells: Cell[], f: string): string => (byField.has(f) ? cellToString(cells[byField.get(f)!]).replace(/[ \t ]+/g, " ").trim() : ""),
    /** 保留換行的文字（進度說明等多行儲存格） */
    text: (cells: Cell[], f: string): string => (byField.has(f) ? cellToString(cells[byField.get(f)!]).replace(/\r\n?/g, "\n").trim() : ""),
    num: (cells: Cell[], f: string): number | null => (byField.has(f) ? parseNumber(cells[byField.get(f)!] instanceof Date ? null : cells[byField.get(f)!]) : null),
  };
}
export type Getter = ReturnType<typeof makeGetter>;

/** 日期解析：Date、Excel 序號、YYYY-MM-DD / YYYY/M/D / YYYYMMDD / 7/1/2026；失敗回 null。以 UTC 日期表示（儲存格日期已是 UTC 午夜） */
export function parseDateLoose(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    if (v >= 20000101 && v <= 20991231) return parseDateLoose(String(v));
    return null;
  }
  const s = String(v ?? "").trim();
  let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(s);
  if (!m) { const m8 = /^(\d{4})(\d{2})(\d{2})$/.exec(s); if (m8) m = m8; }
  if (m) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 ? d : null; }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) { const d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2])); return d.getUTCMonth() === +m[1] - 1 ? d : null; }
  return null;
}
export const ymd = (d: Date) => `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
/** 日期 → 台北時區午夜（存入 DB 的日期慣例：Asia/Taipei 的 00:00） */
export const toTaipeiMidnight = (d: Date) => new Date(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}T00:00:00+08:00`);
/** 由檔名取日期（20261005、261105、2026.10.05） */
export function dateFromFileName(name: string): Date | null {
  const m = /(20\d{2})[._-]?(\d{2})[._-]?(\d{2})/.exec(name) ?? /[_-](\d{2})(\d{2})(\d{2})(?!\d)/.exec(name);
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + +m[1] : +m[1];
  const d = new Date(Date.UTC(y, +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 ? d : null;
}

/** 名稱別名（Alias 表）：normalized → 正規名稱集合；供客戶/代理商/料號比對 */
export type AliasIndex = { canon: (kind: string, normalized: string) => string[]; all: Map<string, Set<string>> };
const stripParen = (s: string) => s.replace(/[（(][^）)]*[）)]/g, " ");
export async function loadAliasIndex(db: Db, kinds: string[]): Promise<AliasIndex> {
  const rows = await db.alias.findMany({ where: { kind: { in: kinds }, pending: false }, select: { kind: true, normalized: true, canonical: true } });
  const groups = new Map<string, Set<string>>(); // `${kind}:${normalized}` → 同組 normalized 集合（別名與正名互通）
  const link = (kind: string, keys: string[]) => {
    const ks = keys.filter(Boolean);
    for (const k of ks) { const g = groups.get(`${kind}:${k}`) ?? new Set<string>(); for (const x of ks) g.add(x); groups.set(`${kind}:${k}`, g); }
  };
  for (const r of rows) {
    const canonVariants = [r.canonical, stripParen(r.canonical), ...[...r.canonical.matchAll(/[（(]([^）)]+)[）)]/g)].map((m) => m[1])].map(normalizeName);
    link(r.kind, [r.normalized, ...canonVariants]);
  }
  return { all: groups, canon: (kind, n) => [...(groups.get(`${kind}:${n}`) ?? [])] };
}
/** 將名稱展開成「自己 + 別名/正名」的正規化 key 集合 */
export function expandKeys(idx: AliasIndex, kinds: string[], names: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    const k = n ? normalizeName(n) : "";
    if (!k) continue;
    out.add(k);
    for (const kind of kinds) for (const x of idx.canon(kind, k)) out.add(x);
  }
  return [...out];
}

export type UserRef = { id: string; name: string; nameZh: string | null; email: string; erpCode: string | null; role: string };
/** 負責業務：email / 英文名 / 中文名 / ERP 代號皆可比對（含停用帳號；不分大小寫） */
export function makeUserResolver(users: UserRef[]) {
  const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  return (raw: string): UserRef | null => {
    const t = norm(raw);
    if (!t) return null;
    return users.find((u) => norm(u.email) === t) ?? users.find((u) => [u.name, u.nameZh ?? "", u.erpCode ?? ""].some((x) => x && norm(x) === t))
      ?? users.find((u) => [u.name, u.nameZh ?? ""].some((x) => x && x.length >= 2 && (t.includes(norm(x)) && norm(x).length >= 3 ? true : false))) ?? null;
  };
}

export const recordsOnlyRows = (r: Records) => r.rows;
export const short = (s: string, n = 60) => (s.length > n ? s.slice(0, n) + "…" : s);

/** 金額欄位是否為 TWD：欄名含 TWD / NT / 台幣，或匯入參數 currency=TWD */
export function twdFields(headers: string[], map: Record<number, string>, ctx: ImportCtx): Set<string> {
  const out = new Set<string>();
  for (const [i, f] of Object.entries(map)) if (ctx.currency === "TWD" || /twd|nt\$|\bnt\b|台幣|新台幣/i.test(headers[+i] ?? "")) out.add(f);
  return out;
}
export const toUsd = (v: number | null, field: string, tw: Set<string>, fx: number): number | null => (v === null ? null : tw.has(field) ? Math.round((v / fx) * 1e6) / 1e6 : v);
