import { calcLineTotal, roundUnitPrice } from "@/lib/format";
import type { ordersForErpExport } from "@/lib/internal/orders";

export const ERP_STATUS_LABEL: Record<string, string> = { DIST_REVIEW: "待代理商主管核准", PENDING: "待審", CONFIRMED: "已確認", SHIPPED: "已出貨", CANCELLED: "取消", REJECTED: "駁回" };
const tpDate = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(d) : "");

/** 代理商訂單 → ERP 匯出列（一行明細一列；終端客戶取「該行」的客戶，舊單才退回整張單的客戶） */
export function erpExportRows(orders: Awaited<ReturnType<typeof ordersForErpExport>>) {
  return orders.flatMap((o) => o.lines.map((l) => ({
    number: o.number, sub: l.subNumber ?? `${o.number}-${String(l.lineNo).padStart(4, "0")}`, lineNo: l.lineNo, date: tpDate(o.orderDate),
    dcode: o.distributor.code, erp: o.distributor.erpCustomerCode ?? "", dname: o.distributor.name, cust: l.customer?.name ?? o.customer?.name ?? "",
    model: l.product.model, qty: l.qty, price: roundUnitPrice(l.unitPrice), amount: calcLineTotal(l.unitPrice, l.qty), cur: "USD",
    src: l.priceSource === "SPO" ? "SPO" : "PB", quote: l.quoteNo ?? "", match: l.quoteMatch ?? "", status: ERP_STATUS_LABEL[o.status] ?? o.status, rdate: tpDate(o.reviewedAt),
  })));
}
