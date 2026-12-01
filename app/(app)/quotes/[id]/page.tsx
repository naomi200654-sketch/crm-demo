import Link from "next/link";
import { checkQuote } from "@/lib/pricing/check";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { isHead, scope, seesAll } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { PageHeader, Tag } from "@/components/server-ui";
import QuoteActions from "@/components/quotes/QuoteActions";
import { DOC_TYPE_LABEL, QUOTE_STATUS_TONE, docStatusLabel } from "@/lib/constants";
import { calcLineTotal, formatCurrency, formatDate, formatDateTime, formatNumber, formatAsp } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function QuoteDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const q = await prisma.quoteOrder.findFirst({
    where: { AND: [{ id }, scope.quoteOrder(s)] },
    include: {
      customer: { select: { id: true, name: true, nameZh: true } },
      product: { select: { model: true, family: true, floorPrice: true } },
      owner: { select: { name: true } },
      approvedBy: { select: { name: true } },
      opportunity: { select: { id: true, closeMonth: true } },
      quote: { select: { id: true, number: true } },
      order: { select: { id: true, number: true, status: true } },
    },
  });
  if (!q) notFound();
  await logAudit(s.userId, "VIEW", "QuoteOrder", id);
  const isQuote = q.type === "QUOTE";
  const editable = isQuote ? q.status !== "CANCELLED" && !(q.order && q.order.status !== "CANCELLED") : q.status === "CONFIRMED";
  const info: [string, React.ReactNode][] = [
    ["客戶", <Link key="c" href={`/customers/${q.customer.id}`} className="text-brand-700 hover:underline">{q.customer.name}</Link>],
    ["產品型號", `${q.product.model}（${q.product.family}）`],
    ["數量", formatNumber(q.qty)],
    ["單價 (USD)", formatAsp(q.price)],
    ["金額", formatCurrency(calcLineTotal(q.price, q.qty))],
    ["日期", formatDate(q.date)],
    ["業務", q.owner.name],
    ["關聯商機", q.opportunity ? <Link key="o" href={`/opportunities/${q.opportunity.id}`} className="text-brand-700 hover:underline">{q.opportunity.closeMonth.replace("-", "/")} 量產商機</Link> : "—"],
    ["ERP 單別／單號", q.erpDocType || q.erpDocNo ? `${q.erpDocType ?? "—"}／${q.erpDocNo ?? "—"}` : "—"],
    ["客戶代號", q.erpCustomerCode ?? "—"],
    ["備註", q.note ?? "—"],
  ];
  const chk = await checkQuote({ productId: q.productId, qty: q.qty, price: q.price, date: q.date, customerId: q.customerId });
  return (
    <div className="space-y-5">
      <PageHeader
        title={`${DOC_TYPE_LABEL[q.type]} ${q.number}`}
        actions={
          <>
            <Tag tone={QUOTE_STATUS_TONE[q.status]}>{docStatusLabel(q.type, q.status)}</Tag>
            <QuoteActions
              id={q.id} type={q.type} status={q.status} isHead={isHead(s)} canDelete={seesAll(s)} canEdit={editable}
              hasOrder={!!q.order} hasActiveOrder={!!q.order && q.order.status !== "CANCELLED"}
              printable={isQuote && q.status !== "PENDING_APPROVAL" && q.status !== "REJECTED"}
            />
          </>
        }
      />
      <div className="card p-4">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {info.map(([k, v]) => <div key={k} className="flex gap-3 text-sm"><dt className="w-24 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
        </dl>
      </div>
      <div className="card overflow-x-auto">
        <p className="card-title border-b border-slate-100 px-4 py-3">報價核價檢查（內部）：{chk.bookName ?? "無適用 Price Book"}・級距 {chk.tierLabel}</p>
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">比對項目</th><th className="th text-right">參考價 (USD)</th><th className="th text-right">差異 (USD)</th><th className="th text-right">差異 %</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{chk.lines.map((l) => (
            <tr key={l.label}><td className="td text-sm">{l.label}</td><td className="td text-right tabular-nums">{formatAsp(l.ref)}</td>
              <td className={`td text-right tabular-nums ${l.diff < 0 ? "text-red-700" : "text-slate-700"}`}>{l.diff > 0 ? "+" : ""}{formatAsp(l.diff)}</td>
              <td className={`td text-right tabular-nums ${l.diff < 0 ? "text-red-700" : "text-slate-700"}`}>{l.diffPct === null ? "—" : `${l.diffPct > 0 ? "+" : ""}${l.diffPct}%`}</td></tr>
          ))}</tbody></table>
        <p className={`px-4 py-3 text-sm font-medium ${chk.verdict === "BELOW" ? "text-red-700" : chk.verdict === "OK" ? "text-green-700" : "text-slate-500"}`}>結論：{chk.verdictText}</p>
      </div>
      {(q.quote || q.order) && (
        <div className="card p-4 text-sm">
          <p className="card-title mb-2">報價 ↔ 訂單關聯</p>
          {q.quote && <p>來源報價：<Link href={`/quotes/${q.quote.id}`} className="text-brand-700 hover:underline">{q.quote.number}</Link></p>}
          {q.order && <p>轉出訂單：<Link href={`/quotes/${q.order.id}`} className="text-brand-700 hover:underline">{q.order.number}</Link>（{docStatusLabel("ORDER", q.order.status)}）</p>}
        </div>
      )}
      {isQuote && (q.floorAtQuote != null || q.approvedAt) && (
        <div className="card p-4 text-sm">
          <p className="card-title mb-2">特價核准記錄</p>
          <p>報價當時底價：{formatAsp(q.floorAtQuote ?? q.product.floorPrice)}（內部資訊）；報價單價：{formatAsp(q.price)}</p>
          {q.approvedAt ? (
            <p className="mt-1">{q.status === "REJECTED" ? "駁回" : "核准"}：{q.approvedBy?.name}・{formatDateTime(q.approvedAt)}・{q.approvalNote ?? "（無備註）"}</p>
          ) : <p className="mt-1 text-purple-700">等待處長核准中</p>}
        </div>
      )}
    </div>
  );
}
