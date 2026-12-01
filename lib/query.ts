export type SP = Record<string, string | string[] | undefined>;
export const sp1 = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || "";
};
export const PAGE_SIZE = 20;
export const MAX_PAGE = 10000;
export const MIN_SEARCH_LEN = 2;
export function pageOf(sp: SP) {
  const p = Math.min(MAX_PAGE, Math.max(1, parseInt(sp1(sp, "page") || "1", 10) || 1));
  return { page: p, skip: (p - 1) * PAGE_SIZE, take: PAGE_SIZE };
}
export function withParams(base: string, sp: SP, patch: Record<string, string | undefined>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const x = Array.isArray(v) ? v[0] : v; if (x) u.set(k, x); }
  for (const [k, v] of Object.entries(patch)) { if (v) u.set(k, v); else u.delete(k); }
  const q = u.toString();
  return q ? `${base}?${q}` : base;
}
/** sort 白名單：不在清單內一律回到預設值 */
export function safeSort<T extends string>(raw: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}
