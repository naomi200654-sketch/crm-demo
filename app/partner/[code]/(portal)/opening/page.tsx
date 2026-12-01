import { requirePartner } from "@/lib/partner/tenant";
import { getOpening, listCatalog, listOpeningRequests } from "@/lib/partner/opening";
import { OpeningChangeForm, OpeningForm } from "@/components/partner/forms";
import { safeColor } from "@/lib/partner/brand";
import { formatDateTime, formatNumber } from "@/lib/format";
import { parsePartnerTabularAction, requestOpeningChangeAction, submitOpeningAction } from "../actions";

export const dynamic = "force-dynamic";
const ST: Record<string, string> = { PENDING: "待審", APPROVED: "已核准", REJECTED: "已駁回" };

export default async function OpeningPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const accent = safeColor(p.distributor.brandColor);
  const [op, catalog, reqs] = await Promise.all([getOpening(p), listCatalog(), listOpeningRequests(p)]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">期初庫存</h1>
      {!op.locked ? (
        <section className="card space-y-3 p-4"><OpeningForm action={submitOpeningAction.bind(null, code)} products={catalog} accent={accent} templateHref={`/partner/${code}/opening/template`} parseFileAction={parsePartnerTabularAction.bind(null, code)} /></section>
      ) : (
        <>
          <section className="card overflow-x-auto">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h2 className="card-title">已送出（已鎖定）</h2><span className="text-xs text-slate-500">送出時間 {op.filledAt ? formatDateTime(op.filledAt) : "—"}</span></div>
            <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">產品型號</th><th className="th">系列</th><th className="th text-right">期初數量</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{op.rows.map((r) => <tr key={r.productId}><td className="td font-medium">{r.model}</td><td className="td text-slate-600">{r.family}</td><td className="td text-right tabular-nums">{formatNumber(r.qty)}</td></tr>)}</tbody></table>
          </section>
          <section className="card space-y-3 p-4">
            <h2 className="card-title">申請修改</h2>
            <p className="text-xs text-slate-500">期初庫存已鎖定。如需修改請提出申請，由原廠業務確認後才會變更。</p>
            <OpeningChangeForm action={requestOpeningChangeAction.bind(null, code)} products={op.rows} accent={accent} />
          </section>
        </>
      )}
      {reqs.length > 0 && (
        <section className="card overflow-x-auto">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">修改申請紀錄</h2></div>
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">申請時間</th><th className="th">型號</th><th className="th text-right">修改後數量</th><th className="th">原因</th><th className="th">狀態</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{reqs.map((r) => <tr key={r.id}><td className="td">{formatDateTime(r.createdAt)}</td><td className="td">{r.product.model}</td><td className="td text-right tabular-nums">{formatNumber(r.newQty)}</td><td className="td">{r.reason}</td><td className="td">{ST[r.status] ?? r.status}</td></tr>)}</tbody></table>
        </section>
      )}
    </div>
  );
}
