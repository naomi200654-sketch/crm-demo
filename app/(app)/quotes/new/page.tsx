import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { scope } from "@/lib/scope";
import { PageHeader } from "@/components/server-ui";
import QuoteCreateForm from "@/components/quotes/QuoteCreateForm";
import { toDateInput } from "@/lib/format";
import { sp1, type SP } from "@/lib/query";

export const dynamic = "force-dynamic";

export default async function NewQuotePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const kind = sp1(sp, "type") === "order" ? "ORDER" : "QUOTE";
  const oppId = sp1(sp, "opportunityId");
  const [customers, products, opps] = await Promise.all([
    prisma.customer.findMany({ where: scope.customer(s), select: { id: true, name: true, nameZh: true }, orderBy: { name: "asc" }, take: 1000 }),
    prisma.product.findMany({ where: { isActive: true }, select: { id: true, model: true, family: true, asp: true, floorPrice: true }, orderBy: { model: "asc" } }),
    prisma.opportunity.findMany({ where: scope.opportunity(s), select: { id: true, customerId: true, closeMonth: true, qty: true, price: true, productId: true, product: { select: { model: true } }, stage: { select: { name: true } } }, take: 1000 }),
  ]);
  const copyId = sp1(sp, "copy");
  const copied = copyId ? await prisma.quoteOrder.findFirst({ where: { AND: [{ id: copyId }, scope.quoteOrder(s)] }, select: { customerId: true, opportunityId: true, productId: true, qty: true, price: true, note: true, erpDocType: true, erpDocNo: true, erpCustomerCode: true } }) : null;
  const pre = oppId ? opps.find((o) => o.id === oppId) : undefined;
  const lines = copied ? [{ productId: copied.productId, qty: copied.qty, price: copied.price }]
    : pre ? [{ productId: pre.productId, qty: pre.qty || undefined, price: pre.price || undefined }] : undefined;
  return (
    <div>
      <PageHeader title={kind === "QUOTE" ? "新增報價" : "新增訂單"} subtitle={kind === "QUOTE" ? "可一次加入多個料號或從 Excel 貼上；單價低於底價的列將為「待處長核准」。每列會各建立一張報價單。" : "可一次加入多個料號；每列會各建立一張訂單（例如 ERP 來源）"} />
      <QuoteCreateForm
        kind={kind} customers={customers} products={products}
        opps={opps.map((o) => ({ id: o.id, customerId: o.customerId, label: `${o.product.model}・${o.stage.name}・${o.closeMonth}` }))}
        defaults={{
          customerId: copied?.customerId ?? pre?.customerId,
          opportunityId: copied?.opportunityId ?? pre?.id,
          date: toDateInput(new Date()),
          note: copied?.note,
          erpDocType: copied?.erpDocType,
          erpDocNo: copied?.erpDocNo,
          erpCustomerCode: copied?.erpCustomerCode,
          lines,
        }}
      />
    </div>
  );
}
