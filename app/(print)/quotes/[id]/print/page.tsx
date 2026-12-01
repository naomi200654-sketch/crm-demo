import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { scope } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import PrintButton from "@/components/quotes/PrintButton";
import { QUOTE_COMPANY_NAME, QUOTE_TERMS } from "@/lib/constants";
import { calcLineTotal, formatAsp, formatCurrency, formatDate, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const cell = "border border-slate-300 px-2 py-1.5";

export default async function QuotePrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const q = await prisma.quoteOrder.findFirst({
    where: { AND: [{ id }, scope.quoteOrder(s), { type: "QUOTE" }] },
    select: {
      id: true, number: true, status: true, qty: true, price: true, date: true, note: true,
      customer: { select: { name: true, nameZh: true, contact: true } },
      product: { select: { model: true, family: true } },
      owner: { select: { name: true } },
    },
  });
  if (!q) notFound();
  await logAudit(s.userId, "VIEW", "QuoteOrder", id, { print: true });
  if (q.status === "PENDING_APPROVAL" || q.status === "REJECTED") {
    return <div className="mx-auto max-w-xl rounded-lg bg-white p-8 text-center text-slate-700">此報價尚未通過處長核准，不可列印。</div>;
  }
  const amount = calcLineTotal(q.price, q.qty);
  return (
    <>
      <style>{`@page { size: A4; margin: 14mm; }`}</style>
      <div className="mx-auto mb-3 flex max-w-[210mm] justify-end print:hidden"><PrintButton /></div>
      <div className="mx-auto min-h-[297mm] max-w-[210mm] bg-white p-10 text-sm text-slate-800 shadow print:min-h-0 print:p-0 print:shadow-none">
        <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
          <div>
            <h1 className="text-xl font-bold">{QUOTE_COMPANY_NAME}</h1>
            <p className="text-xs text-slate-500">報價單 Quotation</p>
          </div>
          <div className="text-right text-xs"><p>單號：{q.number}</p><p>日期：{formatDate(q.date)}</p><p>業務：{q.owner.name}</p></div>
        </div>
        <div className="mt-4">
          <p className="text-xs text-slate-500">客戶</p>
          <p className="text-base font-semibold">{q.customer.name}{q.customer.nameZh ? `（${q.customer.nameZh}）` : ""}</p>
          {q.customer.contact && <p className="text-xs">聯絡窗口：{q.customer.contact}</p>}
        </div>
        <table className="mt-5 w-full border border-slate-300 text-sm">
          <thead className="bg-slate-100">
            <tr>
              <th className={`${cell} text-left`}>產品型號</th><th className={`${cell} text-left`}>系列</th>
              <th className={`${cell} text-right`}>數量</th><th className={`${cell} text-right`}>單價 (USD)</th><th className={`${cell} text-right`}>金額 (USD)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={`${cell} font-medium`}>{q.product.model}</td>
              <td className={cell}>{q.product.family}</td>
              <td className={`${cell} text-right tabular-nums`}>{formatNumber(q.qty)}</td>
              <td className={`${cell} text-right tabular-nums`}>{formatAsp(q.price)}</td>
              <td className={`${cell} text-right font-semibold tabular-nums`}>{formatCurrency(amount)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} className={`${cell} text-right font-semibold`}>總計</td>
              <td className={`${cell} text-right font-bold tabular-nums`}>{formatCurrency(amount)}</td>
            </tr>
          </tfoot>
        </table>
        {q.note && <p className="mt-3 whitespace-pre-wrap text-xs">備註：{q.note}</p>}
        <div className="mt-6">
          <p className="mb-1 text-xs font-semibold">條款</p>
          <ol className="list-decimal space-y-0.5 pl-5 text-xs text-slate-600">{QUOTE_TERMS.map((t) => <li key={t}>{t}</li>)}</ol>
        </div>
        <div className="mt-12 grid grid-cols-2 gap-10 text-xs">
          <div className="border-t border-slate-400 pt-1">客戶確認簽章</div>
          <div className="border-t border-slate-400 pt-1">業務代表簽章</div>
        </div>
      </div>
    </>
  );
}
