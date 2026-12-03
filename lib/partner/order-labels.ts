export const ORDER_LABEL: Record<string, [string, string]> = {
  DIST_REVIEW: ["待貴公司主管核准", "bg-violet-100 text-violet-800"],
  PENDING: ["待原廠審核", "bg-amber-100 text-amber-800"], CONFIRMED: ["已確認", "bg-green-100 text-green-800"], SHIPPED: ["已出貨", "bg-blue-100 text-blue-800"],
  CANCELLED: ["取消", "bg-slate-200 text-slate-600"], REJECTED: ["駁回", "bg-red-100 text-red-700"],
};
/** 內部審核頁用（以原廠角度描述） */
export const ORDER_LABEL_INTERNAL: Record<string, [string, string]> = {
  ...ORDER_LABEL,
  DIST_REVIEW: ["待代理商主管核准", "bg-violet-100 text-violet-800"],
  PENDING: ["待審", "bg-amber-100 text-amber-800"],
};
export const rejectByLabel = (stage: string | null | undefined) => (stage === "DIST" ? "代理商主管退回" : stage === "原廠" ? "原廠駁回" : "駁回");
