import { isoWeek, validPeriod } from "@/lib/documents/types";

const quarter = (m: number) => Math.ceil(m / 3);
const pad = (n: number) => String(n).padStart(2, "0");

/** 依文件類型的慣用粒度，把日期換成期間：DTS=週、QBR=季、其餘=月 */
export function periodFromDate(type: string, y: number, m: number, d: number): string {
  if (type === "DTS") return isoWeek(y, m, d);
  if (type === "QBR") return `${y}-Q${quarter(m)}`;
  return `${y}-${pad(m)}`;
}

function dateFromFilename(name: string): [number, number, number] | null {
  let m = /(?<!\d)(20\d{2})(0[1-9]|1[0-2])([0-2]\d|3[01])(?!\d)/.exec(name);
  if (m) return [+m[1], +m[2], +m[3]];
  m = /(?<!\d)(2[5-9])(0[1-9]|1[0-2])([0-2]\d|3[01])(?!\d)/.exec(name);
  if (m) return [2000 + +m[1], +m[2], +m[3]];
  return null;
}

export type PeriodGuess = { period: string | null; pending: boolean; note?: string };

/**
 * period 的決定順序：明確且格式正確 → 直接採用；日期/區間 → 轉換；空白 → 依檔名日期、信件日期推測。
 * 推測（以及日期轉成期間會有歧義的情況）一律標示 pending=true（待確認）。
 */
export function guessPeriod(type: string, i: { period?: string | null; filename?: string; emailDate?: string | null }): PeriodGuess {
  const p = (i.period ?? "").trim();
  if (p && validPeriod(p)) return { period: p, pending: false };
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p);
  if (m) {
    const out = periodFromDate(type, +m[1], +m[2], +m[3]);
    return { period: out, pending: type !== "DTS", note: `由日期 ${p} 轉換` };
  }
  m = /^(\d{4})\.(\d{1,2})\s*~\s*(\d{4})\.(\d{1,2})$/.exec(p);
  if (m) return { period: `${m[1]}-${pad(+m[2])}`, pending: type !== "ROLLING_FCST", note: `區間 ${p}，取起始月` };
  const f = dateFromFilename(i.filename ?? "");
  if (f) return { period: periodFromDate(type, f[0], f[1], f[2]), pending: true, note: "由檔名日期推測" };
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(i.emailDate ?? "");
  if (m) return { period: periodFromDate(type, +m[1], +m[2], +m[3]), pending: true, note: "由信件日期推測" };
  return { period: null, pending: true, note: "無法推測期間" };
}
