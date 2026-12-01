import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { scope } from "@/lib/scope";
import { PageHeader } from "@/components/server-ui";
import QuoteForm from "@/components/quotes/QuoteForm";
import { updateQuoteOrder } from "@/app/actions/quotes";
import { toDateInput } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function EditQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const q = await prisma.quoteOrder.findFirst({ where: { AND: [{ id }, scope.quoteOrder(s)] } });
  if (!q) notFound();
  const [customers, products, opps] = await Promise.all([
    prisma.customer.findMany({ where: scope.customer(s), select: { id: true, name: true, nameZh: true }, orderBy: { name: "asc" }, take: 1000 }),
    prisma.product.findMany({ where: { OR: [{ isActive: true }, { id: q.productId }] }, select: { id: true, model: true, family: true, asp: true, floorPrice: true }, orderBy: { model: "asc" } }),
    prisma.opportunity.findMany({ where: scope.opportunity(s), select: { id: true, customerId: true, closeMonth: true, product: { select: { model: true } }, stage: { select: { name: true } } }, take: 1000 }),
  ]);
  return (
    <div>
      <PageHeader title={`編輯 ${q.number}`} />
      <QuoteForm
        kind={q.type as "QUOTE" | "ORDER"} customers={customers} products={products}
        opps={opps.map((o) => ({ id: o.id, customerId: o.customerId, label: `${o.product.model}・${o.stage.name}・${o.closeMonth}` }))}
        defaults={{ customerId: q.customerId, opportunityId: q.opportunityId, productId: q.productId, qty: q.qty, price: q.price, date: toDateInput(q.date), note: q.note, erpDocType: q.erpDocType, erpDocNo: q.erpDocNo, erpCustomerCode: q.erpCustomerCode }}
        action={updateQuoteOrder.bind(null, id)} submitLabel="儲存"
      />
    </div>
  );
}
