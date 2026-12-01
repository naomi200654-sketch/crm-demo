export const DOC_TYPES = ["POS", "DTS", "QBR", "FCST", "ROLLING_FCST", "INVENTORY_DOI", "MARKET", "SPO", "MEETING", "OTHER"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  POS: "POS 銷售", DTS: "DTS 週報", QBR: "QBR 季報", FCST: "FCST 預測", ROLLING_FCST: "Rolling FCST", INVENTORY_DOI: "庫存/DOI",
  MARKET: "市場報告", SPO: "SPO 特價", MEETING: "會議/行動事項", OTHER: "其他",
};
export const VISIBILITIES = ["PARTNER_VISIBLE", "INTERNAL_ONLY"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const VIS_LABEL: Record<Visibility, string> = { PARTNER_VISIBLE: "代理商可見", INTERNAL_ONLY: "僅內部" };
export const UPLOADED_VIA = ["PARTNER", "INTERNAL", "BULK_IMPORT"] as const;

/** period：YYYY-MM | YYYY-Qn | YYYY-Www */
export function validPeriod(p: string): boolean {
  let m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(p);
  if (m) return Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
  m = /^(\d{4})-Q[1-4]$/.exec(p);
  if (m) return Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
  m = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(p);
  return !!m && Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
}

/** ISO 週：日期 → YYYY-Www */
export function isoWeek(y: number, mo: number, d: number): string {
  const t = new Date(Date.UTC(y, mo - 1, d));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
