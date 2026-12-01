/** 資料來源篩選：真實（匯入／參考資料／一般手動）與示範（source=DEMO 或名稱以「（範例）」開頭）。 */
export const DEMO_PREFIX = "（範例）";
export const SOURCE_FILTER_OPTIONS = [{ value: "real", label: "真實" }, { value: "demo", label: "示範" }];
export const SOURCE_LABEL: Record<string, string> = { MANUAL: "手動", IMPORT: "匯入", REFERENCE: "參考資料", DEMO: "示範", AI_INGEST: "AI 匯入", PARTNER: "代理商" };
export function isDemo(x: { source?: string | null; name: string }) { return x.source === "DEMO" || x.name.startsWith(DEMO_PREFIX); }
export function sourceWhere(v: string): { OR: object[] } | { AND: object[] } | null {
  if (v === "demo") return { OR: [{ source: "DEMO" }, { name: { startsWith: DEMO_PREFIX } }] };
  if (v === "real") return { AND: [{ source: { not: "DEMO" } }, { NOT: { name: { startsWith: DEMO_PREFIX } } }] };
  return null;
}
export function sourceTag(x: { source?: string | null; name: string }): { label: string; tone: "gray" | "amber" | "green" | "blue" } {
  if (isDemo(x)) return { label: "示範", tone: "amber" };
  if (x.source === "IMPORT") return { label: "匯入", tone: "blue" };
  if (x.source === "REFERENCE") return { label: "參考資料", tone: "green" };
  return { label: SOURCE_LABEL[x.source ?? "MANUAL"] ?? "手動", tone: "gray" };
}
