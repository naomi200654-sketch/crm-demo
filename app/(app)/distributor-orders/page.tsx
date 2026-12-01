import { requireSession } from "@/lib/session";
import { listOrdersForReview } from "@/lib/internal/orders";
import { PageHeader, Empty } from "@/components/server-ui";
import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber, roundUnitPrice } from "@/lib/format";
import { ActionButton, FormModal } from "@/components/ui";
import { confirmOrderAction, orderStatusAction, rejectOrderAction } from "@/app/actions/pricing";

export const dynamic = "force-dynamic";
const ST: Record<string, [string, string]> = {
  PENDING: ["待審", "bg-amber-100 text-amber-800"], CONFIRMED: ["已確認", "bg-green-100 text-green-800"], SHIPPED: ["已出貨", "bg-blue-100 text-blue-800"],
  CANCELLED: ["取消", "bg-slate-200 text-slate-600"], REJECTED: ["駁回", "bg-red-100 text-red-700"],
};
const usd = (n: number) => `US$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function DistributorOrdersPage() {
  const s = await requireSession();
  const rows = await listOrdersForReview(s);
  return (
    <div className="space-y-4">
      <PageHeader title="代理商訂單審核" subtitle="代理商入口送出的訂單；單價由伺服器依特價（SPO）／Price Book 計算並快照。負責業務或主管確認、駁回，確認後可標記出貨" />
      {rows.length === 0 && <div className="card"><Empty>沒有代理商訂單</Empty></div>}
      {rows.map((o) => (
        <div key={o.id} className="card space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><span className="font-semibold text-slate-800">{o.number}</span><span className={`badge ml-2 ${ST[o.status]?.[1] ?? ""}`}>{ST[o.status]?.[0] ?? o.status}</span></div>
            <div className="text-xs text-slate-500">{formatDateTime(o.orderDate)}</div>
          </div>
          <div className="text-sm text-slate-600">代理商：<b>{o.distributor.name}</b>（負責業務 {o.distributor.owner?.name ?? "未指定"}）・下單人 {o.submittedBy.name}・終端客戶 {o.customer?.name ?? "—"}・合計 <b>{formatCurrency(o.total)}</b></div>
          {o.internalNote && <div className="text-xs text-slate-600">代理商備註：{o.internalNote}</div>}
          <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="th">料號</th><th className="th text-right">數量</th><th className="th text-right">單價</th><th className="th text-right">小計</th><th className="th">價格來源</th><th className="th text-right">底價</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{o.lines.map((l) => (
              <tr key={l.id}><td className="td font-medium">{l.product.model}</td><td className="td text-right tabular-nums">{formatNumber(l.qty)}</td><td className="td text-right tabular-nums">{formatAsp(l.unitPrice)}</td><td className="td text-right tabular-nums">{formatCurrency(calcLineTotal(l.unitPrice, l.qty))}</td>
                <td className="td text-xs">{l.priceSource === "SPO" ? "特價 SPO" : "Price Book"}（{l.priceBookVersion ?? "—"}）</td>
                <td className={`td text-right text-xs tabular-nums ${l.product.floorPrice > 0 && roundUnitPrice(l.unitPrice) < roundUnitPrice(l.product.floorPrice) ? "text-red-600" : "text-slate-500"}`}>{l.product.floorPrice > 0 ? formatAsp(l.product.floorPrice) : "—"}</td></tr>))}</tbody></table>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {o.status === "PENDING" && <>
              <ActionButton className="btn-primary" action={confirmOrderAction.bind(null, o.id)}>確認訂單</ActionButton>
              <FormModal trigger="駁回" title="駁回訂單" action={rejectOrderAction.bind(null, o.id)} submitLabel="確認駁回">
                <p className="text-xs text-amber-700">理由會顯示給代理商，請勿寫入底價或其他代理商資訊。</p>
                <textarea name="reason" required maxLength={300} rows={3} className="input" placeholder="駁回理由（必填）" />
              </FormModal>
            </>}
            {o.status === "CONFIRMED" && <ActionButton className="btn-primary" confirmText="標記為已出貨？" action={orderStatusAction.bind(null, o.id, "SHIPPED")}>標記已出貨</ActionButton>}
            {(o.status === "PENDING" || o.status === "CONFIRMED") && <ActionButton className="btn-secondary" confirmText="確定取消此訂單？特價額度會釋放。" action={orderStatusAction.bind(null, o.id, "CANCELLED")}>取消訂單</ActionButton>}
            {o.reviewedBy && <span className="text-xs text-slate-500">{o.reviewedBy.name} 於 {formatDateTime(o.reviewedAt)} 處理{o.status === "REJECTED" ? `・駁回：${o.rejectReason}` : ""}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
