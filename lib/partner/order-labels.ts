export const ORDER_LABEL: Record<string, [string, string]> = {
  PENDING: ["待審", "bg-amber-100 text-amber-800"], CONFIRMED: ["已確認", "bg-green-100 text-green-800"], SHIPPED: ["已出貨", "bg-blue-100 text-blue-800"],
  CANCELLED: ["取消", "bg-slate-200 text-slate-600"], REJECTED: ["駁回", "bg-red-100 text-red-700"],
};
