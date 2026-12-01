const TZ = "Asia/Taipei";

const usd2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** 單價四捨五入至 2 位小數（顯示、試算與新建／編輯寫入共用）。不批次覆寫資料庫既有歷史原值。 */
export function roundUnitPrice(v: number | null | undefined): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9)) / 100;
}

/** 總額 = 四捨五入後單價 × 數量，再四捨五入至分 */
export function calcLineTotal(unitPrice: number, qty: number): number {
  const u = roundUnitPrice(unitPrice);
  const q = Number(qty);
  if (!Number.isFinite(q)) return 0;
  return Math.round(u * q * 100 + (q >= 0 && u >= 0 ? 1e-9 : -1e-9)) / 100;
}

/** US$1,234,567.00 */
export function formatCurrency(amount: number | null | undefined): string {
  const v = amount ?? 0;
  return `${v < 0 ? "-" : ""}US$${usd2.format(Math.abs(v))}`;
}

/** 精簡顯示（圖表軸用）：US$1.2M / US$350K */
export function formatCompactUsd(amount: number): string {
  const a = Math.abs(amount);
  const s = amount < 0 ? "-" : "";
  if (a >= 1e6) return `${s}US$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${s}US$${(a / 1e3).toFixed(0)}K`;
  return `${s}US$${a.toFixed(0)}`;
}

/** ASP / 單價（2026-11-19 處長要求統一顯示 2 位小數）：US$0.85；儲存值不變 */
export function formatAsp(price: number | null | undefined): string {
  const v = price ?? 0;
  return `${v < 0 ? "-" : ""}US$${usd2.format(Math.abs(v))}`;
}

export function formatNumber(n: number | null | undefined): string {
  return int.format(n ?? 0);
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio == null || !isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(digits)}%`;
}

function parts(date: Date | string, withTime: boolean) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(date))) o[p.type] = p.value;
  return o;
}

/** YYYY/MM/DD（Asia/Taipei） */
export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const p = parts(date, false);
  return `${p.year}/${p.month}/${p.day}`;
}

/** YYYY/MM/DD HH:mm（Asia/Taipei） */
export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const p = parts(date, true);
  return `${p.year}/${p.month}/${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

/** <input type="date"> 用的 YYYY-MM-DD（台北時區） */
export function toDateInput(date: Date | string | null | undefined): string {
  if (!date) return "";
  const p = parts(date, false);
  return `${p.year}-${p.month}-${p.day}`;
}

/** 將 YYYY-MM-DD 視為台北時間 00:00 */
export function parseDateInput(v: string | null | undefined): Date | null {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00+08:00`);
  return isNaN(d.getTime()) ? null : d;
}

export function formatYearMonth(year: number, month: number): string {
  return `${year}/${String(month).padStart(2, "0")}`;
}

/** 台北時區目前的年、月 */
export function currentYearMonth(now = new Date()): { year: number; month: number } {
  const p = parts(now, false);
  return { year: Number(p.year), month: Number(p.month) };
}
