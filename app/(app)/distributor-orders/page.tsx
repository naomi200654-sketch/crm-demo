import Link from "next/link";
import { requireSession } from "@/lib/session";
import { quoteOptionsForLines, reviewDistributorOptions, searchOrdersForReview } from "@/lib/internal/orders";
import { Pagination } from "@/components/list-ui";
import { pageOf, type SP } from "@/lib/query";
import QuotePicker from "@/components/admin/QuotePicker";
import { PageHeader, Empty } from "@/components/server-ui";
import { calcLineTotal, formatAsp, formatCurrency, formatDate, formatDateTime, formatNumber, roundUnitPrice } from "@/lib/format";
import { ActionButton, FormModal } from "@/components/ui";
import { confirmOrderAction, orderStatusAction, rejectOrderAction, updateLineQuoteAction } from "@/app/actions/pricing";
import { ORDER_LABEL_INTERNAL as ST, rejectByLabel } from "@/lib/partner/order-labels";

export const dynamic = "force-dynamic";
const MATCH: Record<string, [string, string]> = { SPO: ["SPO 報價", "text-green-700"], PB: ["Price Book 報價", "text-sky-700"], NONE: ["未找到", "text-red-600"], MANUAL: ["手動", "text-slate-600"] };

export default async function DistributorOrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const raw = await searchParams;
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) ?? "";
  const date = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const sp = { status: one(raw.status) in ST ? one(raw.status) : "", dist: one(raw.dist).slice(0, 40), q: one(raw.q).trim().slice(0, 60), cust: one(raw.cust).trim().slice(0, 60), from: date(one(raw.from)), to: date(one(raw.to)) };
  const filtered = !!(sp.status || sp.dist || sp.q || sp.cust || sp.from || sp.to);
  const { page, skip, take } = pageOf(raw);
  const [{ rows, total }, distOpts] = await Promise.all([searchOrdersForReview(s, { status: sp.status, dist: sp.dist, q: sp.q, cust: sp.cust, from: sp.from, to: sp.to }, { skip, take }), reviewDistributorOptions(s)]);
  const exportHref = `/distributor-orders/export?${new URLSearchParams({ search: "1", q: sp.q, cust: sp.cust, dist: sp.dist, st: sp.status, from: sp.from, to: sp.to }).toString()}`;
  const pageSp: SP = Object.fromEntries(Object.entries(sp).filter(([, v]) => v));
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
      <PageHeader title="代理商訂單審核／查詢" subtitle="流程：代理商下單人員送出 → 代理商主管核准 → 原廠業務確認。每一行有自己的終端客戶與子單號；報價單號由系統依「代理商＋終端客戶＋料號」自動比對（先 SPO、再 Price Book），代理商看不到，可在此修改。" />
      <div className="flex flex-wrap gap-2">
        <a className="btn-secondary" href="/distributor-orders/export?status=CONFIRMED">匯出 ERP Excel（已確認）</a>
        <a className="btn-ghost" href="/distributor-orders/export?status=PENDING,CONFIRMED,SHIPPED">匯出（待審＋已確認＋已出貨）</a>
        <Link className="btn-ghost" href="/admin/erp-quotes">ERP 報價單匯入</Link>
      </div>
      <form key={JSON.stringify(sp)} method="get" className="card grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="order-search">
        <div><label className="label" htmlFor="f-q">單號（系統單號／子單號／代理商訂單號）</label>
          <input id="f-q" name="q" defaultValue={sp.q} maxLength={60} className="input" placeholder="例：DO-2026、PO-1206" /></div>
        <div><label className="label" htmlFor="f-cust">終端客戶（名稱或代碼）</label>
          <input id="f-cust" name="cust" defaultValue={sp.cust} maxLength={60} className="input" placeholder="例：Summit、峰會、O001" /></div>
        <div><label className="label" htmlFor="f-dist">代理商</label>
          <select id="f-dist" name="dist" defaultValue={sp.dist} className="input">
            <option value="">全部代理商</option>
            {dists.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></div>
        <div><label className="label" htmlFor="f-status">狀態</label>
          <select id="f-status" name="status" defaultValue={sp.status} className="input">
            <option value="">全部狀態</option>
            {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
          </select></div>
        <div><label className="label" htmlFor="f-from">下單日（起）</label><input id="f-from" name="from" type="date" defaultValue={sp.from} className="input" /></div>
        <div><label className="label" htmlFor="f-to">下單日（迄）</label><input id="f-to" name="to" type="date" defaultValue={sp.to} className="input" /></div>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
          <button className="btn-primary" type="submit">查詢</button>
          {filtered && <Link className="btn-ghost" href="/distributor-orders">清除</Link>}
          <a className="btn-secondary" href={exportHref} data-testid="export-search">匯出 Excel（依目前條件，共 {total} 張）</a>
          <span className="ml-auto text-xs text-slate-500">共 {total} 張・最新下單在上</span>
        </div>
      </form>
      {rows.length === 0 && <div className="card"><Empty>{filtered ? "找不到符合條件的訂單" : "沒有代理商訂單"}</Empty></div>}
      {rows.map((o) => (
        <div key={o.id} id={o.id} className="card scroll-mt-20 space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><span className="font-semibold text-slate-800">{o.number}</span><span className={`badge ml-2 ${ST[o.status]?.[1] ?? ""}`}>{ST[o.status]?.[0] ?? o.status}</span>
              <span className="ml-3 text-sm text-slate-600">代理商訂單號 <b className="tabular-nums">{o.poNumber ?? "—"}</b></span>
              {o.requestedDate && <span className="ml-3 text-sm text-slate-600">希望交期 {formatDate(o.requestedDate)}</span>}</div>
            <div className="flex items-center gap-2 text-xs text-slate-500">{formatDateTime(o.orderDate)}<Link className="btn-ghost btn-sm" target="_blank" href={`/distributor-orders/${o.id}/print`}>列印／PDF</Link></div>
          </div>
          <div className="text-sm text-slate-600">代理商：<b>{o.distributor.name}</b>（負責業務 {o.distributor.owner?.name ?? "未指定"}）・下單人 {o.submittedBy.name}・代理商主管核准 {o.distApprovedBy ? `${o.distApprovedBy.name}（${formatDateTime(o.distApprovedAt)}）` : "—"}・合計 <b>{formatCurrency(o.total)}</b></div>
          {o.internalNote && <div className="text-xs text-slate-600">代理商備註：{o.internalNote}</div>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="th">子單號</th><th className="th">終端客戶</th><th className="th">料號</th><th className="th text-right">數量</th><th className="th text-right">單價</th><th className="th text-right">小計</th><th className="th">價格來源</th><th className="th">報價單號</th><th className="th text-right">底價</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{o.lines.map((l) => (
                <tr key={l.id}><td className="td text-xs tabular-nums text-slate-500">{l.subNumber ?? "—"}</td><td className="td">{l.customer?.code && <span className="mr-1 text-xs tabular-nums text-slate-500">{l.customer.code}</span>}{l.customer?.name ?? o.customer?.name ?? "—"}</td><td className="td font-medium">{l.product.model}</td><td className="td text-right tabular-nums">{formatNumber(l.qty)}</td><td className="td text-right tabular-nums">{formatAsp(l.unitPrice)}</td><td className="td text-right tabular-nums">{formatCurrency(calcLineTotal(l.unitPrice, l.qty))}</td>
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
      <Pagination base="/distributor-orders" sp={pageSp} page={page} total={total} />
    </div>
  );
}
