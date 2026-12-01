/**
 * 匯入用純函式（不依賴 Next / DB）：名稱正規化、相似度、區域/狀態/等級正規化、個人 Email 判斷、金額換算。
 */
const SUFFIX = /(股份有限公司|有限公司|股份|公司|co\.?,?\s*ltd\.?|company\s+limited|corporation|corp\.?|incorporated|inc\.?|limited|ltd\.?|llc|gmbh|co\.?)/gi;

/** 正規化名稱：全形轉半形、小寫、移除「（範例）」、公司字尾、空白與標點 */
export function normalizeName(raw: string): string {
  let s = raw.normalize("NFKC").toLowerCase();
  s = s.replace(/[(（]\s*範例\s*[)）]/g, "").replace(/範例/g, "");
  s = s.replace(SUFFIX, " ");
  s = s.replace(/[\s\p{P}\p{S}]+/gu, "");
  return s;
}

function bigrams(s: string) {
  const set = new Set<string>();
  if (s.length < 2) { if (s) set.add(s); return set; }
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
/** 兩個已正規化名稱的相近度（含「包含」判斷） */
export function nameScore(k: string, x: string): number {
  if (!k || !x) return 0;
  if (k === x) return 1;
  if (Math.min(k.length, x.length) >= 4 && (k.includes(x) || x.includes(k))) return 0.9;
  return similarity(k, x);
}

// ---------- Email ----------
const PERSONAL_DOMAINS = [
  "gmail.com", "googlemail.com", "yahoo.", "ymail.com", "rocketmail.com", "hotmail.", "outlook.", "live.", "msn.com", "qq.com", "vip.qq.com", "163.com", "126.com", "yeah.net",
  "sina.com", "sina.cn", "sohu.com", "foxmail.com", "icloud.com", "me.com", "mac.com", "aol.com", "protonmail.com", "proton.me", "139.com", "189.cn", "wo.cn", "tom.com", "hotmail", "outlook",
];
export function emailDomain(email: string): string {
  return (email.split("@")[1] ?? "").trim().toLowerCase();
}
export function isPersonalEmail(email: string): boolean {
  const d = emailDomain(email);
  if (!d) return false;
  return PERSONAL_DOMAINS.some((p) => (p.endsWith(".") ? d.startsWith(p) || d.includes("." + p) : d === p || d.endsWith("." + p)));
}
const EMAIL_RE = /[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i;
export function extractEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = String(raw).match(EMAIL_RE);
  return m ? m[0].toLowerCase() : null;
}
export type EmailDecision = { value: string | null; kind: "none" | "invalid" | "personal" | "work_skipped" | "work_kept" };
/** 依 C.2 規則決定 email：個人信箱一律丟棄；公司信箱僅在 includeWork 時保留 */
export function decideEmail(raw: string | null | undefined, includeWork: boolean): EmailDecision {
  const t = (raw ?? "").trim();
  if (!t) return { value: null, kind: "none" };
  const e = extractEmail(t);
  if (!e) return { value: null, kind: "invalid" };
  if (isPersonalEmail(e)) return { value: null, kind: "personal" };
  if (!includeWork) return { value: null, kind: "work_skipped" };
  return { value: e, kind: "work_kept" };
}
/** 列表頁遮罩：a***@domain */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return "";
  const [u, d] = email.split("@");
  return `${(u ?? "").slice(0, 1)}***@${d ?? ""}`;
}

// ---------- 區域 / 狀態 / 等級 ----------
export function normRegion(raw: string | null | undefined): { value: "TW" | "CN" | "US" | "OTHER" | null; known: boolean } {
  const t = (raw ?? "").trim().normalize("NFKC").toLowerCase();
  if (!t) return { value: null, known: true };
  if (/^(tw|taiwan|台灣|臺灣|台湾|台|roc|r\.o\.c\.?)$/.test(t) || t.includes("台灣") || t.includes("臺灣")) return { value: "TW", known: true };
  if (/^(cn|china|prc|mainland|大陸|大陆|中國|中国|中國大陸|中国大陆)$/.test(t) || /(華南|华南|華東|华东|華北|华北|華中|华中|西南|東北|东北|深圳|上海|北京|廣東|广东|江蘇|江苏|浙江)/.test(t)) return { value: "CN", known: true };
  if (/^(us|usa|u\.s\.a?\.?|united states.*|america|美國|美国|美洲)$/.test(t)) return { value: "US", known: true };
  return { value: "OTHER", known: false };
}
export function normStatus(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim().toLowerCase();
  if (!t) return null;
  if (/^(註冊|注册|registered|register)/.test(t)) return "REGISTERED";
  if (/^(開發中|开发中|developing|dev)/.test(t)) return "DEVELOPING";
  if (/^(合作中|active|合作)/.test(t)) return "ACTIVE";
  if (/^(暫停|暂停|paused|pause|inactive)/.test(t)) return "PAUSED";
  return null;
}
export function normTier(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim().toUpperCase();
  const m = t.match(/^([ABC])\b/) ?? t.match(/(?:LEVEL|等級|等级|TIER)\s*([ABC])/);
  return m ? m[1] : null;
}

// ---------- 金額 ----------
export const DEFAULT_TWD_USD = 28.51;
export function twdToUsd(twd: number, rate = DEFAULT_TWD_USD): number {
  return Math.round((twd / rate) * 10000) / 10000;
}
export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,\s$]|NT|TWD|USD|US\$|NT\$/gi, "").trim();
  if (!s || s === "-" || /^#/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
