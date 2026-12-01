/** DTS 實務規則（純函式；頁面、server action、測試共用） */
import { calcLineTotal } from "@/lib/format";
export const STALE_DAYS = 90;
export const STALE_REASON = "90 天未更新自動結案";
export const REG_VALID_MONTHS = 3;
const DAY = 86_400_000;

/** 商機最後更新：lastUpdatedAt 與 updatedAt 取較新者 */
export const lastTouched = (o: { lastUpdatedAt?: Date | null; updatedAt?: Date | null }) =>
  new Date(Math.max(o.lastUpdatedAt?.getTime() ?? 0, o.updatedAt?.getTime() ?? 0));

/** 「Pending」或更早階段（sortOrder ≤ Pending）且超過 90 天無更新 → 建議結案。已成交/失敗不算。 */
export function isStale(o: { lastUpdatedAt?: Date | null; updatedAt?: Date | null; stage: { sortOrder: number; isWon: boolean; isLost: boolean } }, cutoffSortOrder: number, now = new Date()): boolean {
  if (o.stage.isWon || o.stage.isLost || o.stage.sortOrder > cutoffSortOrder) return false;
  return now.getTime() - lastTouched(o).getTime() > STALE_DAYS * DAY;
}
export const staleCutoffDate = (now = new Date()) => new Date(now.getTime() - STALE_DAYS * DAY);

/** DTS 習慣的「月潛在營收」= 數量 × 單價 ÷ 12（USD，四捨五入到分） */
export const monthlyPotential = (qty: number, price: number) => Math.round((calcLineTotal(price, qty) / 12) * 100 + 1e-9) / 100;

/** 報備核准後 3 個月內須有更新（lastConfirmedAt，無則核准日），否則「已逾期，須重新確認」 */
export function addMonths(d: Date, m: number) { const x = new Date(d); x.setMonth(x.getMonth() + m); return x; }
export function registrationExpired(r: { status: string; lastConfirmedAt?: Date | null; reviewedAt?: Date | null }, now = new Date()): boolean {
  if (r.status !== "APPROVED") return false;
  const base = r.lastConfirmedAt ?? r.reviewedAt;
  if (!base) return false;
  return addMonths(base, REG_VALID_MONTHS).getTime() < now.getTime();
}
