import { notFound } from "next/navigation";
import { requirePartner } from "@/lib/partner/tenant";
import { getOrder } from "@/lib/partner/orders";
import { ORDER_LABEL } from "@/lib/partner/order-labels";
import OrderPrintSheet from "@/components/print/OrderPrintSheet";
import PrintButton from "@/components/print/PrintButton";

export const dynamic = "force-dynamic";

/** 代理商訂單列印頁（獨立版面，可另存 PDF）。僅能列印自家訂單；不含報價單號等內部欄位 */
export default async function PartnerOrderPrint({ params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const p = await requirePartner(code);
  const o = await getOrder(p, id);
  if (!o) notFound();
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-3 flex max-w-4xl justify-end gap-2 print:hidden"><PrintButton /></div>
      <OrderPrintSheet o={{
        number: o.number, statusLabel: ORDER_LABEL[o.status]?.[0] ?? o.status, orderDate: o.orderDate, total: o.total,
        distributorName: o.distributor.name, submittedBy: o.submittedBy.name, distApprovedBy: o.distApprovedBy?.name ?? null, distApprovedAt: o.distApprovedAt,
        reviewedBy: o.status === "CONFIRMED" || o.status === "SHIPPED" ? "已確認" : null /* 不對代理商揭露原廠人員姓名 */, reviewedAt: o.status === "CONFIRMED" || o.status === "SHIPPED" ? o.reviewedAt : null,
        lines: o.lines.map((l) => ({ ...l, customer: l.customer ?? o.customer })),
      }} />
    </div>
  );
}
