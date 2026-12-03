import Link from "next/link";
import clsx from "clsx";
import { FileSpreadsheet, FilePlus, ClipboardCheck, Plus } from "lucide-react";
import { getRegionFilter, requireSession } from "@/lib/session";
import { loadDashboard } from "@/lib/dashboard";
import { alertLogIds } from "@/lib/audit-alerts";
import { BP_YEAR, REGION_LABEL } from "@/lib/constants";
import { isAdmin, scope, seesAll } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { registrationExpired, staleCutoffDate } from "@/lib/dts-rules";
import { pendingCutoffSortOrder } from "@/lib/stages-lookup";
import { reviewScope } from "@/lib/internal/review";
import { orderScope } from "@/lib/internal/orders";
import { formatCurrency, formatDate, formatPercent } from "@/lib/format";
import { PageHeader, ProgressBar, Empty } from "@/components/server-ui";
import { DistCountChart, FunnelChart, RankChart, RegionChart } from "@/components/dashboard/Charts";
import AlertSummary, { type AlertItem } from "@/components/dashboard/AlertSummary";

export const dynamic = "force-dynamic";

function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "red" }) {
  return (
    <div className={clsx("card min-w-0 p-3 sm:p-4", tone === "red" && "border-red-300 bg-red-50")}>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={clsx("mt-1 break-words text-xl font-bold tabular-nums sm:text-2xl", tone === "red" ? "text-red-700" : "text-slate-800")}>{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function ActionCard({ href, icon, title, note, primary }: { href: string; icon: React.ReactNode; title: string; note?: string; primary?: boolean }) {
  return (
    <Link href={href} className={clsx("card flex min-w-0 items-center gap-3 p-3 transition hover:border-brand-300 hover:shadow-sm sm:p-4", primary && "border-brand-200 bg-brand-50/40")}>
      <span className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", primary ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700")}>{icon}</span>
      <span className="min-w-0">
        <span className="block font-semibold text-slate-800">{title}</span>
        {note && <span className="block text-xs text-slate-500">{note}</span>}
      </span>
    </Link>
  );
}

export default async function DashboardPage() {
  const s = await requireSession();
  const f = await getRegionFilter(s);
  const d = await loadDashboard(s, f, BP_YEAR);
  const alertCount = s.role === "ADMIN" ? (await alertLogIds(7)).length : 0;
  const cutoffStage = await pendingCutoffSortOrder(prisma);
  const [staleCount, pendingRegs, pendingOrders, regs] = await Promise.all([
    cutoffStage == null ? Promise.resolve(0) : prisma.opportunity.count({ where: { AND: [scope.opportunity(s, f), { stage: { isWon: false, isLost: false, sortOrder: { lte: cutoffStage } } }, { lastUpdatedAt: { lt: staleCutoffDate() } }, { updatedAt: { lt: staleCutoffDate() } }] } }),
    prisma.customerRegistration.count({ where: { AND: [reviewScope(s), { status: "PENDING" }] } }),
    prisma.distributorOrder.count({ where: { AND: [orderScope(s), { status: "PENDING" }] } }),
    prisma.customerRegistration.findMany({ where: { AND: [reviewScope(s), { status: "APPROVED" }] }, select: { status: true, lastConfirmedAt: true, reviewedAt: true } }),
  ]);
  const expiredRegs = regs.filter((r) => registrationExpired(r)).length;
  const pendingReview = pendingRegs + pendingOrders;
  const t = d.target;
  const fcRatio = t && t.amount > 0 ? d.forecastYear / t.amount : null;
  const ordRatio = t && t.amount > 0 ? d.orderActual / t.amount : null;

  const alerts: AlertItem[] = [];
  if (s.role === "ADMIN") alerts.push({ href: "/admin/audit?alert=1", title: `稽核告警 ${alertCount} 筆`, detail: "近 7 天大量匯出或非工作時間操作", tone: "amber" });
  if (staleCount > 0) alerts.push({ href: "/opportunities?view=list&stale=1", title: `${staleCount} 筆商機建議結案`, detail: "評估中或更早階段，超過 90 天未更新", tone: "amber" });
  if (expiredRegs > 0) alerts.push({ href: "/registrations", title: `${expiredRegs} 筆客戶註冊已逾期`, detail: "核准後超過 3 個月未更新，須重新確認", tone: "amber" });
  if (d.overdueCount > 0) alerts.push({ href: "/visits?view=overdue", title: `${d.overdueCount} 項待辦已逾期`, detail: "請儘速處理", tone: "red" });

  const reviewHref = pendingRegs > 0 ? "/registrations" : "/distributor-orders";
  const reviewNote = pendingReview === 0
    ? "目前沒有待審事項"
    : [pendingRegs ? `註冊 ${pendingRegs}` : null, pendingOrders ? `訂單 ${pendingOrders}` : null].filter(Boolean).join("、");

  return (
    <div className="space-y-5">
      <PageHeader title="總覽" subtitle={`區域：${REGION_LABEL[f]}${seesAll(s) ? "" : "・全處數字僅顯示彙總，明細僅限自己負責的資料"}`} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <ActionCard href="/opportunities?new=1" primary icon={<Plus size={18} />} title="＋ 新增商機" note="從客戶與料號建立一筆新商機" />
        <ActionCard href="/quotes?new=1" icon={<FilePlus size={18} />} title="＋ 開立報價" note="為客戶開立報價單" />
        <ActionCard href={reviewHref} icon={<ClipboardCheck size={18} />} title="待審核事項" note={reviewNote} />
        <ActionCard href={isAdmin(s) ? "/import" : "/documents"} icon={<FileSpreadsheet size={18} />} title="大量匯入資料" note={isAdmin(s) ? "Excel / CSV 匯入中心" : "上傳文件至文件中心"} />
      </div>

      <AlertSummary items={alerts} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card min-w-0 p-3 sm:p-4">
          <div className="text-xs font-medium text-slate-500">{d.year} 年度目標達成率</div>
          <div className="mt-1 break-words text-xl font-bold tabular-nums text-slate-800 sm:text-2xl">{formatPercent(fcRatio)}</div>
          <div className="mt-1 text-xs text-slate-500">加權預估營收 {formatCurrency(d.forecastYear)} ／ 目標 {t ? formatCurrency(t.amount) : "未設定"}</div>
          <div className="mt-2"><ProgressBar ratio={fcRatio} /></div>
          {t?.isPlaceholder && <p className="mt-2 text-[11px] text-slate-400">目前為佔位目標，非正式數字</p>}
        </div>
        <Kpi label={`${d.year} 已下單金額`} value={formatCurrency(d.orderActual)} sub={<>對目標 {formatPercent(ordRatio)}（不含已取消訂單）</>} />
        <Kpi label="加權預估營收（全處）" value={formatCurrency(d.forecastTotal)} sub={`${d.oppCount} 件商機・數量 × 單價 × 階段機率`} />
        <Kpi label="逾期待辦" value={d.overdueCount} tone={d.overdueCount > 0 ? "red" : undefined} sub={d.overdueCount > 0 ? "請儘速處理" : "目前沒有逾期"} />
      </div>

      <div className="card min-w-0 overflow-x-auto p-3 sm:p-4">
        <h2 className="card-title mb-1">BP vs 滾動預估（未來 7 個月）</h2>
        <p className="mb-2 text-xs text-slate-500">BP＝年度目標 ÷ 12；滾動預估＝該月預計結案商機的加權預估營收（數量 × 單價 × 階段機率），依目前區域篩選。</p>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-slate-50"><tr><th className="th">月份</th><th className="th text-right">BP（US$）</th><th className="th text-right">滾動預估（US$）</th><th className="th text-right">差異</th><th className="th text-right">達成</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {d.rolling.map((r) => {
              const gap = r.bp != null ? r.forecast - r.bp : null;
              return (
                <tr key={r.month}>
                  <td className="td tabular-nums">{r.month}{r.placeholder && <span className="ml-1 text-[11px] text-slate-400">（佔位 BP）</span>}</td>
                  <td className="td text-right tabular-nums">{r.bp != null ? formatCurrency(r.bp) : "未設定"}</td>
                  <td className="td text-right tabular-nums">{formatCurrency(r.forecast)}</td>
                  <td className={clsx("td text-right tabular-nums", gap != null && gap < 0 ? "text-red-600" : "text-emerald-700")}>{gap != null ? formatCurrency(gap) : "—"}</td>
                  <td className="td text-right tabular-nums">{r.bp ? formatPercent(r.forecast / r.bp) : "—"}</td>
                </tr>
              );
            })}
            <tr className="font-semibold"><td className="td">合計</td>
              <td className="td text-right tabular-nums">{formatCurrency(d.rolling.reduce((a, r) => a + (r.bp ?? 0), 0))}</td>
              <td className="td text-right tabular-nums">{formatCurrency(d.rolling.reduce((a, r) => a + r.forecast, 0))}</td><td className="td" /><td className="td" /></tr>
          </tbody>
        </table>
      </div>

      <div className="card p-3 sm:p-4">
        <h2 className="card-title mb-2">近期（7 天內）與逾期待辦{seesAll(s) ? "" : "（僅自己）"}</h2>
        {d.todos.length === 0 ? <Empty>近期沒有待辦</Empty> : (
          <ul className="divide-y divide-slate-100">
            {d.todos.map((t) => (
              <li key={t.id} className={clsx("flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2 text-sm", t.overdue && "rounded-lg bg-red-50")}>
                <span className={clsx("w-24 shrink-0 tabular-nums sm:w-28", t.overdue ? "font-semibold text-red-700" : "text-slate-600")}>{formatDate(t.due)}</span>
                {t.overdue ? <span className="badge bg-red-600 text-white">逾期</span> : <span className="badge bg-sky-100 text-sky-700">近期</span>}
                <Link href={`/visits?customerId=${t.customerId}`} className="font-medium text-brand-700 hover:underline">{t.customer}</Link>
                <span className="min-w-0 flex-1 truncate text-slate-700">{t.text}</span>
                {seesAll(s) && <span className="text-xs text-slate-500">{t.owner}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card min-w-0 overflow-hidden p-3 sm:p-4"><h2 className="card-title mb-2">管線漏斗（商機數）</h2><FunnelChart data={d.funnel} /></div>
        <div className="card min-w-0 overflow-hidden p-3 sm:p-4"><h2 className="card-title mb-2">代理商客戶數</h2>
          {d.distCounts.length ? <DistCountChart data={d.distCounts} /> : <Empty>沒有資料</Empty>}</div>
        <div className="card min-w-0 overflow-hidden p-3 sm:p-4"><h2 className="card-title mb-2">區域比較（台灣 / 中國大陸，不受區域篩選影響）</h2><RegionChart data={d.regions} /></div>
        <div className="card min-w-0 overflow-hidden p-3 sm:p-4"><h2 className="card-title mb-2">業務加權預估營收排行{seesAll(s) ? "" : "（僅顯示自己與其他合計）"}</h2><RankChart data={d.ranking} /></div>
      </div>
    </div>
  );
}
