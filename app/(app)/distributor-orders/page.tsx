import Link from "next/link";
import { requireSession } from "@/lib/session";
import { listOrdersForReview, quoteOptionsForLines, reviewDistributorOptions } from "@/lib/internal/orders";
import QuotePicker from "@/components/admin/QuotePicker";
import { PageHeader, Empty } from "@/components/server-ui";
import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber, roundUnitPrice } from "@/lib/format";
import { ActionButton, FormModal } from "@/components/ui";
import { confirmOrderAction, orderStatusAction, rejectOrderAction, updateLineQuoteAction } from "@/app/actions/pricing";
import { ORDER_LABEL_INTERNAL as ST, rejectByLabel } from "@/lib/partner/order-labels";

export const dynamic = "force-dynamic";
const MATCH: Record<string, [string, string]> = { SPO: ["SPO 報價", "text-green-700"], PB: ["Price Book 報價", "text-sky-700"], NONE: ["未找到", "text-red-600"], MANUAL: ["手動", "text-slate-600"] };

export default async function DistributorOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string | string[]; dist?: string | string[] }> }) {
  const s = await requireSession();
  const raw = await searchParams;
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) ?? "";
  const sp = { status: one(raw.status) in ST ? one(raw.status) : "", dist: one(raw.dist).slice(0, 40) };
  const [rows, distOpts] = await Promise.all([listOrdersForReview(s, { status: sp.status || undefined, distributorId: sp.dist || undefined }), reviewDistributorOptions(s)]);
  const dists = distOpts.map((d) => [d.id, d.name] as const);
  const quotes = await quoteOptionsForLines(rows.flatMap((o) => o.lines.map((l) => l.productId)), rows.map((o) => o.distributorId));
  const fmtUsd = (n: number) => `US$${roundUnitPrice(n).toFixed(2)}`;
  const quoteOpts = (distributorId: string, productId: string, customerId: string | null) =>
    quotes.filter((q) => q.productId === productId && (q.distributorId === distributorId || (q.distributorId == null && q.distributorCode == null)))
      // 只列：同客戶的報價、或不限客戶的通用報價（他客戶的 SPO 不列，必要時手動輸入）
      .filter((q) => q.customerId == null || q.customerId === customerId)
      .sort((a, b) => Number(b.customerId != null && b.customerId === customerId) - Number(a.customerId != null && a.customerId === customerId));
  return (
    <div className="space-y-4">
      <PageHeader title="代理商訂單審核" subtitle="流程：代理商下單人員送出 → 代理商主管核准 → 原廠業務確認。每一行有自己的終端客戶與子單號；報價單號由系統依「代理商＋終端客戶＋料號」自動比對（先 SPO、再 Price Book），代理商看不到，可在此修改。" />
      <div className="flex flex-wrap gap-2">
        <a className="btn-secondary" href="/distributor-orders/export?status=CONFIRMED">匯出 ERP Excel（已確認）</a>
        <a className="btn-ghost" href="/distributor-orders/export?status=PENDING,CONFIRMED,SHIPPED">匯出（待審＋已確認＋已出貨）</a>
        <Link className="btn-ghost" href="/admin/erp-quotes">ERP 報價單匯入</Link>
      </div>
      <form key={`${sp.status}|${sp.dist}`} method="get" className="card flex flex-wrap items-end gap-2 p-3">
        <div><label className="label" htmlFor="f-status">狀態</label>
          <select id="f-status" name="status" defaultValue={sp.status} className="input">
            <option value="">全部狀態</option>
            {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
          </select></div>
        <div><label className="label" htmlFor="f-dist">代理商</label>
          <select id="f-dist" name="dist" defaultValue={sp.dist} className="input">
            <option value="">全部代理商</option>
            {dists.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></div>
        <button className="btn-primary" type="submit">篩選</button>
        {(sp.status || sp.dist) && <Link className="btn-ghost" href="/distributor-orders">清除</Link>}
        <span className="ml-auto text-xs text-slate-500">共 {rows.length} 筆</span>
      </form>
      {rows.length === 0 && <div className="card"><Empty>沒有代理商訂單</Empty></div>}
      {rows.map((o) => (
        <div key={o.id} id={o.id} className="card scroll-mt-20 space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><span className="font-semibold text-slate-800">{o.number}</span><span className={`badge ml-2 ${ST[o.status]?.[1] ?? ""}`}>{ST[o.status]?.[0] ?? o.status}</span></div>
            <div className="flex items-center gap-2 text-xs text-slate-500">{formatDateTime(o.orderDate)}<Link className="btn-ghost btn-sm" target="_blank" href={`/distributor-orders/${o.id}/print`}>列印／PDF</Link></div>
          </div>
          <div className="text-sm text-slate-600">代理商：<b>{o.distributor.name}</b>（負責業務 {o.distributor.owner?.name ?? "未指定"}）・下單人 {o.submittedBy.name}・代理商主管核准 {o.distApprovedBy ? `${o.distApprovedBy.name}（${formatDateTime(o.distApprovedAt)}）` : "—"}・合計 <b>{formatCurrency(o.total)}</b></div>
          {o.internalNote && <div className="text-xs text-slate-600">代理商備註：{o.internalNote}</div>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="th">子單號</th><th className="th">終端客戶</th><th className="th">料號</th><th className="th text-right">數量</th><th className="th text-right">單價</th><th className="th text-right">小計</th><th className="th">價格來源</th><th className="th">報價單號</th><th className="th text-right">底價</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{o.lines.map((l) => (
                <tr key={l.id}><td className="td text-xs tabular-nums text-slate-500">{l.subNumber ?? "—"}</td><td className="td">{l.customer?.name ?? o.customer?.name ?? "—"}</td><td className="td font-medium">{l.product.model}</td><td className="td text-right tabular-nums">{formatNumber(l.qty)}</td><td className="td text-right tabular-nums">{formatAsp(l.unitPrice)}</td><td className="td text-right tabular-nums">{formatCurrency(calcLineTotal(l.unitPrice, l.qty))}</td>
                  <td className="td text-xs">{l.priceSource === "SPO" ? "特價 SPO" : "Price Book"}（{l.priceBookVersion ?? "—"}）</td>
                  <td className="td text-xs"><div className="tabular-nums">{l.quoteNo ?? "—"}</div><div className={MATCH[l.quoteMatch ?? "NONE"]?.[1]}>{MATCH[l.quoteMatch ?? "NONE"]?.[0]}</div>
                    {["DIST_REVIEW", "PENDING", "CONFIRMED"].includes(o.status) && (
                      <FormModal trigger="改" triggerClassName="btn-ghost btn-sm !px-1.5" title={`修改報價單號（${l.subNumber ?? l.product.model}）`} action={updateLineQuoteAction.bind(null, o.id, l.id)} submitLabel="儲存">
                        <QuotePicker current={l.quoteNo} options={quoteOpts(o.distributorId, l.productId, l.customerId).map((q) => ({ id: q.id, quoteNo: q.quoteNo, label: `${q.quoteNo}｜${q.kind}｜${q.customerNameRaw || "通用"}｜${fmtUsd(q.unitPrice)}｜到期 ${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(q.expiryDate)}` }))} />
                        <p className="text-xs text-slate-500">修改會留稽核紀錄；代理商看不到報價單號。</p>
                      </FormModal>)}
                  </td>
                  <td className={`td text-right text-xs tabular-nums ${l.product.floorPrice > 0 && roundUnitPrice(l.unitPrice) < roundUnitPrice(l.product.floorPrice) ? "text-red-600" : "text-slate-500"}`}>{l.product.floorPrice > 0 ? formatAsp(l.product.floorPrice) : "—"}</td></tr>))}</tbody></table>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {o.status === "DIST_REVIEW" && <span className="text-xs text-violet-700">等待代理商主管核准，核准後才能確認。</span>}
            {o.status === "PENDING" && <>
              <ActionButton className="btn-primary" action={confirmOrderAction.bind(null, o.id)}>確認訂單</ActionButton>
              <FormModal trigger="駁回" title="駁回訂單" action={rejectOrderAction.bind(null, o.id)} submitLabel="確認駁回">
                <p className="text-xs text-amber-700">理由會顯示給代理商，請勿寫入底價或其他代理商資訊。</p>
                <textarea name="reason" required maxLength={300} rows={3} className="input" placeholder="駁回理由（必填）" />
              </FormModal>
            </>}
            {o.status === "CONFIRMED" && <ActionButton className="btn-primary" confirmText="標記為已出貨？" action={orderStatusAction.bind(null, o.id, "SHIPPED")}>標記已出貨</ActionButton>}
            {["DIST_REVIEW", "PENDING", "CONFIRMED"].includes(o.status) && <ActionButton className="btn-secondary" confirmText="確定取消此訂單？特價額度會釋放。" action={orderStatusAction.bind(null, o.id, "CANCELLED")}>取消訂單</ActionButton>}
            {o.status === "REJECTED" && <span className="text-xs text-red-700">{rejectByLabel(o.rejectStage)}：{o.rejectReason}</span>}
            {o.reviewedBy && o.status !== "REJECTED" && <span className="text-xs text-slate-500">{o.reviewedBy.name} 於 {formatDateTime(o.reviewedAt)} 處理</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
