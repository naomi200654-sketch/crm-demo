import Link from "next/link";
import { isStale, lastTouched, monthlyPotential } from "@/lib/dts-rules";
import { pendingCutoffSortOrder } from "@/lib/stages-lookup";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { forecastAmount } from "@/lib/forecast";
import { requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { PageHeader, Tag, Empty, RegionBadge } from "@/components/server-ui";
import { docStatusLabel, QUOTE_STATUS_TONE, DOC_TYPE_LABEL } from "@/lib/constants";
import { calcLineTotal, formatCurrency, formatDate, formatDateTime, formatNumber, formatAsp } from "@/lib/format";
import OppDetailActions from "@/components/opp/OppDetailActions";
import { loadOppOptions } from "../options";

export const dynamic = "force-dynamic";

export default async function OpportunityDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const o = await prisma.opportunity.findFirst({
    where: { AND: [{ id }, scope.opportunity(s)] },
    include: {
      customer: { select: { id: true, name: true, nameZh: true, region: true, distributor: { select: { name: true } } } },
      product: { select: { model: true, family: true } }, stage: true, owner: { select: { id: true, name: true } },
      stageChanges: { orderBy: { createdAt: "desc" }, include: { fromStage: { select: { name: true } }, toStage: { select: { name: true } }, user: { select: { name: true } } } },
      quoteOrders: { orderBy: { createdAt: "desc" }, select: { id: true, number: true, type: true, status: true, qty: true, price: true, date: true } },
    },
  });
  if (!o) notFound();
  await logAudit(s.userId, "VIEW", "Opportunity", id);
  const opts = await loadOppOptions(s);
  // 編輯時，目前客戶即使不在清單（理論上不會）也要能顯示
  const customers = opts.customers.some((c) => c.id === o.customer.id) ? opts.customers : [...opts.customers, { id: o.customer.id, name: o.customer.name, nameZh: o.customer.nameZh }];
  const forecast = forecastAmount(o.qty, o.price, o.stage.probability);
  const [stageAlias, staleCutoff] = await Promise.all([
    prisma.stageAlias.findFirst({ where: { stageId: o.stageId }, select: { label: true } }),
    pendingCutoffSortOrder(prisma),
  ]);
  const rowsInfo: [string, React.ReactNode][] = [
    ["客戶", <Link key="c" href={`/customers/${o.customer.id}`} className="text-brand-700 hover:underline">{o.customer.name}</Link>],
    ["區域", <RegionBadge key="r" region={o.customer.region} />],
    ["代理商", o.customer.distributor?.name ?? "直銷"],
    ["產品型號", `${o.product.model}（${o.product.family}）`],
    ["應用", o.application ?? "—"],
    ["預估總量", formatNumber(o.qty)],
    ["單價 (USD)", formatAsp(o.price)],
    ["總額", formatCurrency(calcLineTotal(o.price, o.qty))],
    ["預計量產月", o.closeMonth.replace("-", "/")],
    ["負責業務", o.owner.name],
    ["競品", o.competitor ?? "—"],
    ["下一步", o.nextStep ?? "—"],
    ["月潛在營收", `${formatCurrency(monthlyPotential(o.qty, o.price))}／月`],
    ["最後更新", formatDate(lastTouched(o))],
    ["最新進度", o.latestProgress ?? "—"],
    ...(o.dtsStatusRaw ? [["DTS 原文狀態", o.dtsStatusRaw] as [string, React.ReactNode]] : []),
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        title={`${o.customer.name}・${o.product.model}`}
        subtitle={`階段：${o.stage.name}（${o.stage.probability}%）${stageAlias ? `・DTS：${stageAlias.label}` : ""}${staleCutoff != null && isStale(o, staleCutoff) ? "・⚠ 超過 90 天未更新，建議結案" : ""}`}
        actions={
          <>
            <Link href={`/quotes/new?opportunityId=${o.id}`} className="btn-secondary">建立報價</Link>
            <Link href={`/opportunities?view=list&new=1&copy=${o.id}`} className="btn-secondary">複製一筆</Link>
            <OppDetailActions
              id={o.id} currentStageId={o.stageId} isLost={o.stage.isLost} canTransfer={seesAll(s)} canDelete={seesAll(s)}
              customers={customers} products={opts.products} stages={opts.stages} users={opts.users}
              defaults={{ customerId: o.customerId, productId: o.productId, application: o.application, qty: o.qty, price: o.price, closeMonth: o.closeMonth, ownerId: o.ownerId, nextStep: o.nextStep, competitor: o.competitor, lostReason: o.lostReason, latestProgress: o.latestProgress, probability: o.stage.probability }}
            />
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <p className="card-title mb-3">基本資料</p>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {rowsInfo.map(([k, v]) => <div key={k} className="flex gap-3 text-sm"><dt className="w-24 shrink-0 text-slate-500">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
          </dl>
          {o.stage.isLost && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">失敗原因：{o.lostReason}</p>}
        </div>
        <div className="card p-4">
          <p className="card-title mb-3">加權預估營收</p>
          <div className="text-2xl font-bold tabular-nums text-slate-800">{formatCurrency(forecast)}</div>
          <p className="mt-1 text-xs text-slate-500">{formatNumber(o.qty)} × {formatAsp(o.price)} × {o.stage.probability}%</p>
        </div>
      </div>
      <div className="card">
        <p className="card-title border-b border-slate-100 px-4 py-3">階段異動紀錄</p>
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">時間</th><th className="th">異動</th><th className="th">操作者</th><th className="th">原因</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {o.stageChanges.map((c) => (
              <tr key={c.id}>
                <td className="td whitespace-nowrap">{formatDateTime(c.createdAt)}</td>
                <td className="td">{c.fromStage?.name ?? "（新建）"} → <span className="font-medium">{c.toStage.name}</span></td>
                <td className="td">{c.user.name}</td>
                <td className="td">{c.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {o.stageChanges.length === 0 && <Empty>尚無異動紀錄</Empty>}
      </div>
      <div className="card">
        <p className="card-title border-b border-slate-100 px-4 py-3">相關報價 / 訂單</p>
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">單號</th><th className="th">類型</th><th className="th">狀態</th><th className="th text-right">數量</th><th className="th text-right">單價</th><th className="th">日期</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {o.quoteOrders.map((q) => (
              <tr key={q.id}>
                <td className="td"><Link href={`/quotes/${q.id}`} className="text-brand-700 hover:underline">{q.number}</Link></td>
                <td className="td">{DOC_TYPE_LABEL[q.type]}</td>
                <td className="td"><Tag tone={QUOTE_STATUS_TONE[q.status]}>{docStatusLabel(q.type, q.status)}</Tag></td>
                <td className="td text-right tabular-nums">{formatNumber(q.qty)}</td>
                <td className="td text-right tabular-nums">{formatAsp(q.price)}</td>
                <td className="td">{formatDate(q.date)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {o.quoteOrders.length === 0 && <Empty>尚無報價或訂單</Empty>}
      </div>
    </div>
  );
}
