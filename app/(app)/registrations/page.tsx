import { requireSession } from "@/lib/session";
import { listOpeningRequestsForReview, listRegistrationsForReview } from "@/lib/internal/review";
import { PageHeader, Empty } from "@/components/server-ui";
import { formatDate, formatDateTime, formatAsp, formatNumber } from "@/lib/format";
import { ApproveForm, OpeningReviewButtons, RejectModal } from "@/components/registrations/ReviewActions";
import { approveRegAction, reconfirmRegAction, rejectRegAction, reviewOpeningAction } from "@/app/actions/registrations";
import { registrationExpired } from "@/lib/dts-rules";
import { ActionButton } from "@/components/ui";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const ST: Record<string, [string, string]> = { PENDING: ["待審", "bg-amber-100 text-amber-800"], APPROVED: ["已核准", "bg-green-100 text-green-800"], REJECTED: ["已駁回", "bg-red-100 text-red-700"] };

export default async function RegistrationsPage() {
  const s = await requireSession();
  const [regs, reqs] = await Promise.all([listRegistrationsForReview(s), listOpeningRequestsForReview(s)]);
  const openings = await prisma.inventoryOpening.findMany({ where: { OR: reqs.filter((r) => r.status === "PENDING").map((r) => ({ distributorId: r.distributorId, productId: r.productId })) }, select: { distributorId: true, productId: true, qty: true } });
  const cur = new Map(openings.map((o) => [`${o.distributorId}:${o.productId}`, o.qty]));
  return (
    <div className="space-y-4">
      <PageHeader title="代理商註冊審核" subtitle="確認客戶歸屬與查重後核准，建立正式客戶（狀態：註冊）；一個客戶只能屬一家代理商" />
      <section className="space-y-3">
        {regs.length === 0 && <div className="card"><Empty>沒有註冊</Empty></div>}
        {regs.map((r) => (
          <div key={r.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-slate-800">{r.nameEn}</span>{r.nameZh && <span className="ml-2 text-sm text-slate-500">{r.nameZh}</span>}
                <span className={`badge ml-2 ${ST[r.status][1]}`}>{ST[r.status][0]}</span>
                {r.dupFlag && r.status === "PENDING" && <span className="badge ml-1 bg-red-100 text-red-700">疑似重複</span>}
              </div>
              <div className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</div>
            </div>
            <div className="text-sm text-slate-600">代理商：<b>{r.distributor.name}</b>（{r.distributor.code}，負責業務 {r.distributor.owner?.name ?? "未指定"}）・窗口 {r.contactName}{r.contactInfo ? `（${r.contactInfo}）` : ""}・終端應用 {r.application}{r.productCategory ? `・產品類別 ${r.productCategory}` : ""}・預估量 {formatNumber(r.estQty)}{r.projectName ? `・專案 ${r.projectName}` : ""}{r.productModel ? `・預計料號 ${r.productModel}` : ""}{r.targetPrice != null ? `・預估單價 ${formatAsp(r.targetPrice)}` : ""}</div>
            {r.info && (r.info.customers.length > 0 || r.info.registrations.length > 0) && (
              <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                <div className="font-medium">查重結果（僅內部可見）</div>
                <ul className="mt-1 list-disc pl-4">
                  {r.info.customers.map((c) => <li key={c.id}>既有客戶：{c.name}（{c.distributorName ?? "直銷"}）{c.exact ? "・名稱相同" : "・名稱相近"}</li>)}
                  {r.info.registrations.map((c) => <li key={c.id}>其他註冊：{c.nameEn}（{c.distributorName}・{ST[c.status]?.[0] ?? c.status}）{c.exact ? "・名稱相同" : "・名稱相近"}</li>)}
                </ul>
              </div>
            )}
            {r.status === "PENDING" ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <ApproveForm action={approveRegAction.bind(null, r.id)} dup={r.dupFlag} />
                <RejectModal action={rejectRegAction.bind(null, r.id)} />
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">{r.reviewedBy?.name ?? "—"} 於 {r.reviewedAt ? formatDate(r.reviewedAt) : "—"} {r.status === "REJECTED" ? `駁回：${r.rejectReason}` : "核准"}
                {r.status === "APPROVED" && <span>・最近確認 {formatDate(r.lastConfirmedAt ?? r.reviewedAt)}</span>}
                {registrationExpired(r) && <><span className="badge bg-red-100 text-red-700">已逾期，須重新確認</span><ActionButton className="btn-secondary py-0.5 text-xs" action={reconfirmRegAction.bind(null, r.id)}>重新確認</ActionButton></>}
              </div>
            )}
          </div>
        ))}
      </section>
      <section id="opening" className="card scroll-mt-20 overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">期初庫存修改申請</h2></div>
        {reqs.length === 0 ? <Empty>沒有申請</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">代理商</th><th className="th">型號</th><th className="th text-right">目前</th><th className="th text-right">修改為</th><th className="th">原因</th><th className="th">申請</th><th className="th">狀態</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {reqs.map((r) => (
                <tr key={r.id}>
                  <td className="td">{r.distributor.name}</td><td className="td">{r.product.model}</td>
                  <td className="td text-right tabular-nums">{cur.has(`${r.distributorId}:${r.productId}`) ? formatNumber(cur.get(`${r.distributorId}:${r.productId}`)) : "—"}</td>
                  <td className="td text-right font-semibold tabular-nums">{formatNumber(r.newQty)}</td><td className="td">{r.reason}</td>
                  <td className="td text-xs">{r.requestedBy.name}<div className="text-slate-400">{formatDateTime(r.createdAt)}</div></td>
                  <td className="td"><span className={`badge ${ST[r.status][1]}`}>{ST[r.status][0]}</span></td>
                  <td className="td whitespace-nowrap text-right">{r.status === "PENDING" && <OpeningReviewButtons approve={reviewOpeningAction.bind(null, r.id, true)} reject={reviewOpeningAction.bind(null, r.id, false)} />}</td>
                </tr>
              ))}
            </tbody></table>
        )}
      </section>
    </div>
  );
}
