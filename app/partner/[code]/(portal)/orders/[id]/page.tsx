import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePartner } from "@/lib/partner/tenant";
import { getOrder, myPartnerRole } from "@/lib/partner/orders";
import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber } from "@/lib/format";
import { ORDER_LABEL, rejectByLabel } from "@/lib/partner/order-labels";
import { ActionButton, FormModal } from "@/components/ui";
import { distApproveOrderAction, distRejectOrderAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function OrderDetail({ params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const p = await requirePartner(code);
  const [o, role] = await Promise.all([getOrder(p, id), myPartnerRole(p)]); // { id, distributorId } 查詢：他家訂單一律 404
  if (!o) notFound();
  return (
    <div className="space-y-4">
      <Link href={`/partner/${code}/orders`} className="text-sm text-slate-500 hover:underline">← 回訂單列表</Link>
      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-slate-800">{o.number}<span className={`badge ml-3 ${ORDER_LABEL[o.status]?.[1] ?? ""}`}>{ORDER_LABEL[o.status]?.[0] ?? o.status}</span></h1>
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-500">{formatDateTime(o.orderDate)}</span>
            <Link href={`/partner/${code}/print/orders/${o.id}`} target="_blank" className="btn-secondary btn-sm">列印／存 PDF</Link>
          </div>
        </div>
        <div className="text-sm text-slate-600">下單人：{o.submittedBy.name}・主管核准：{o.distApprovedBy ? `${o.distApprovedBy.name}（${formatDateTime(o.distApprovedAt)}）` : "—"}</div>
        {o.status === "REJECTED" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{rejectByLabel(o.rejectStage)}理由：{o.rejectReason ?? "—"}</p>}
        {o.status === "DIST_REVIEW" && (role === "APPROVER" ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">
            <span>此訂單由下單人員送出，請您確認後核准，核准後才會送交原廠。</span>
            <ActionButton className="btn-primary" confirmText="確認核准並送交原廠？" action={distApproveOrderAction.bind(null, code, o.id)}>核准送出</ActionButton>
            <FormModal trigger="退回" title="退回給下單人員" action={distRejectOrderAction.bind(null, code, o.id)} submitLabel="確認退回">
              <textarea name="reason" required maxLength={300} rows={3} className="input" placeholder="退回理由（必填）" />
            </FormModal>
          </div>
        ) : <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">等待貴公司主管核准後，才會送交原廠。</p>)}
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50"><tr><th className="th">子單號</th><th className="th">終端客戶</th><th className="th">料號</th><th className="th text-right">數量</th><th className="th text-right">單價（USD）</th><th className="th text-right">小計（USD）</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{o.lines.map((l) => <tr key={l.id}><td className="td text-xs tabular-nums text-slate-500">{l.subNumber ?? "—"}</td><td className="td">{l.customer?.name ?? o.customer?.name ?? "—"}</td><td className="td font-medium">{l.product.model}<div className="text-xs text-slate-500">{l.product.description}</div></td><td className="td text-right tabular-nums">{formatNumber(l.qty)}</td><td className="td text-right tabular-nums">{formatAsp(l.unitPrice)}</td><td className="td text-right tabular-nums">{formatCurrency(calcLineTotal(l.unitPrice, l.qty))}</td></tr>)}</tbody>
            <tfoot>
              {(() => {
                // 依終端客戶小計（依第一次出現順序）
                const g = new Map<string, { label: string; qty: number; cents: number; n: number }>();
                for (const l of o.lines) { const c = l.customer ?? o.customer; const k = c ? `${c.name}\u0000${c.nameZh ?? ""}` : "__none__"; const x = g.get(k) ?? { label: c ? (c.nameZh && c.nameZh !== c.name ? `${c.name}（${c.nameZh}）` : c.name) : "—", qty: 0, cents: 0, n: 0 }; x.qty += l.qty; x.cents += Math.round(calcLineTotal(l.unitPrice, l.qty) * 100); x.n += 1; g.set(k, x); }
                return g.size > 1 ? [...g.entries()].map(([k, x]) => (
                  <tr key={k} data-testid="detail-customer-subtotal" className="bg-slate-50/60 text-sm"><td className="td text-xs text-slate-500" colSpan={3}>小計：{x.label}（{x.n} 行）</td><td className="td text-right tabular-nums">{formatNumber(x.qty)}</td><td className="td" /><td className="td text-right tabular-nums">{formatCurrency(x.cents / 100)}</td></tr>
                )) : null;
              })()}
              <tr><td className="td font-semibold" colSpan={5}>合計</td><td className="td text-right text-base font-bold tabular-nums">{formatCurrency(o.total)}</td></tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
