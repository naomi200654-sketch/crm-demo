import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { getOrderForPrint } from "@/lib/internal/orders";
import { ORDER_LABEL_INTERNAL } from "@/lib/partner/order-labels";
import { parseProfileSnapshot } from "@/lib/partner/orders";
import OrderPrintSheet from "@/components/print/OrderPrintSheet";
import PrintButton from "@/components/print/PrintButton";

export const dynamic = "force-dynamic";

/** 內部列印代理商訂單（含報價單號） */
export default async function InternalOrderPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const o = await getOrderForPrint(s, id);
  if (!o) notFound();
  return (
    <div>
      <div className="mx-auto mb-3 flex max-w-4xl justify-end print:hidden"><PrintButton /></div>
      <OrderPrintSheet showQuote o={{
        number: o.number, statusLabel: ORDER_LABEL_INTERNAL[o.status]?.[0] ?? o.status, orderDate: o.orderDate, total: o.total,
        distributorName: o.distributor.name, submittedBy: o.submittedBy.name, distApprovedBy: o.distApprovedBy?.name ?? null, distApprovedAt: o.distApprovedAt,
        reviewedBy: o.status === "CONFIRMED" || o.status === "SHIPPED" ? o.reviewedBy?.name ?? null : null, reviewedAt: o.status === "CONFIRMED" || o.status === "SHIPPED" ? o.reviewedAt : null, lines: o.lines.map((l) => ({ ...l, customer: l.customer ?? o.customer })),
        poNumber: o.poNumber, requestedDate: o.requestedDate, remark: o.internalNote,
        profile: parseProfileSnapshot(o.profileSnapshot) ?? { distributorName: o.distributor.name, legalName: o.distributor.legalName, companyAddress: o.distributor.companyAddress, billTo: o.distributor.billTo, shipTo: o.distributor.shipTo, paymentTerms: o.distributor.paymentTerms, incoterms: o.distributor.incoterms },
      }} />
    </div>
  );
}
