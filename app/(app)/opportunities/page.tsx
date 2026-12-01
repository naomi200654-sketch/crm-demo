import Link from "next/link";
import clsx from "clsx";
import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { PageHeader, Tag, Empty, RegionBadge } from "@/components/server-ui";
import { FilterBar, FilterSearch, FilterSelect, Pagination } from "@/components/list-ui";
import { forecastAmount } from "@/lib/forecast";
import { MAX_PAGE, PAGE_SIZE, safeSort, sp1, withParams, type SP } from "@/lib/query";
import { calcLineTotal, formatCurrency } from "@/lib/format";
import { REGION_LABEL, STAGE_LEGEND } from "@/lib/constants";
import Kanban from "@/components/opp/Kanban";
import OppCreate from "@/components/opp/OppCreate";
import OppBatchPaste from "@/components/opp/OppBatchPaste";
import OppListBatch from "@/components/opp/OppListBatch";
import { loadOppOptions } from "./options";
import type { Prisma } from "@prisma/client";
import { FormModal } from "@/components/ui";
import { closeStaleOpportunities } from "@/app/actions/opportunities";
import { isStale, lastTouched, monthlyPotential, staleCutoffDate, STALE_REASON } from "@/lib/dts-rules";
import { isDemoOpportunity } from "@/lib/demo-data";
import { pendingCutoffSortOrder } from "@/lib/stages-lookup";

export const dynamic = "force-dynamic";

const SORTS: Record<string, string> = { closeMonth: "預計量產月", forecast: "Forecast", amount: "總額", updated: "最近更新" };

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const globalRegion = await getRegionFilter(s);
  const view = sp1(sp, "view") === "list" ? "list" : "board";
  const regionP = sp1(sp, "region");
  const region = regionP === "TW" || regionP === "CN" ? regionP : globalRegion;
  const staleOnly = sp1(sp, "stale") === "1";
  const openNew = sp1(sp, "new") === "1";
  const copyId = sp1(sp, "copy");
  const cutoff = await pendingCutoffSortOrder(prisma);
  const stageF = sp1(sp, "stage"), ownerF = sp1(sp, "owner"), distF = sp1(sp, "distributor"), q = sp1(sp, "q");
  const sort = safeSort(sp1(sp, "sort"), Object.keys(SORTS), "closeMonth");

  const and: Prisma.OpportunityWhereInput[] = [scope.opportunity(s, region)];
  if (stageF) and.push({ stageId: stageF });
  if (ownerF && seesAll(s)) and.push({ ownerId: ownerF });
  if (distF) and.push({ customer: distF === "direct" ? { distributorId: null } : { distributorId: distF } });
  if (staleOnly && cutoff != null) and.push({ stage: { isWon: false, isLost: false, sortOrder: { lte: cutoff } }, lastUpdatedAt: { lt: staleCutoffDate() }, updatedAt: { lt: staleCutoffDate() } });
  if (staleOnly && cutoff == null) and.push({ id: "__no_pending_stage__" });
  if (q) and.push({ OR: [{ customer: { name: { contains: q } } }, { customer: { nameZh: { contains: q } } }, { product: { model: { contains: q } } }, { application: { contains: q } }] });

  const [opts, opps, distributors] = await Promise.all([
    loadOppOptions(s),
    prisma.opportunity.findMany({
      where: { AND: and }, take: 600, orderBy: { updatedAt: "desc" },
      select: {
        id: true, qty: true, price: true, closeMonth: true, application: true, projectName: true, source: true, stageId: true, updatedAt: true, lastUpdatedAt: true, latestProgress: true,
        stage: { select: { sortOrder: true, isWon: true, isLost: true } },
        customer: { select: { name: true, nameZh: true, source: true, region: true, distributor: { select: { name: true } } } },
        product: { select: { model: true } }, owner: { select: { name: true } },
      },
    }),
    prisma.distributor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const copyFrom = copyId ? await prisma.opportunity.findFirst({
    where: { AND: [{ id: copyId }, scope.opportunity(s)] },
    select: { customerId: true, productId: true, application: true, stageId: true, qty: true, price: true, closeMonth: true, ownerId: true, nextStep: true, competitor: true },
  }) : null;
  const prob = new Map(opts.stages.map((st) => [st.id, st.probability]));
  const rows = opps.map((o) => ({ ...o, isDemo: isDemoOpportunity(o), forecast: forecastAmount(o.qty, o.price, prob.get(o.stageId) ?? 0), amount: calcLineTotal(o.price, o.qty), stale: cutoff != null && isStale(o, cutoff), touched: lastTouched(o), monthly: monthlyPotential(o.qty, o.price) }));
  const staleCount = rows.filter((r) => r.stale).length;

  const filterBar = (
    <FilterBar reset={withParams("/opportunities", sp, { stale: undefined, q: undefined, stage: undefined, owner: undefined, distributor: undefined, region: undefined, page: undefined, sort: undefined })} extraHidden={{ view }}>
      <FilterSearch value={q} placeholder="客戶、型號、應用" />
      {view === "list" && <FilterSelect name="stage" label="階段" value={stageF} options={opts.stages.map((st) => ({ value: st.id, label: st.name }))} />}
      <div className="min-w-[8rem] flex-1 sm:flex-none">
        <label className="label">區域</label>
        <select name="region" defaultValue={region} className="input">
          {(["ALL", "TW", "CN"] as const).map((r) => <option key={r} value={r}>{REGION_LABEL[r]}</option>)}
        </select>
      </div>
      {seesAll(s) && <FilterSelect name="owner" label="業務" value={ownerF} options={opts.users.map((u) => ({ value: u.id, label: u.name }))} />}
      <FilterSelect name="distributor" label="代理商" value={distF} options={[{ value: "direct", label: "直銷" }, ...distributors.map((d) => ({ value: d.id, label: d.name }))]} />
      <FilterSelect name="stale" label="建議結案" value={staleOnly ? "1" : ""} all="全部" options={[{ value: "1", label: "只看 90 天未更新" }]} />
      {view === "list" && <FilterSelect name="sort" label="排序" value={sort} all="預設" options={Object.entries(SORTS).map(([value, label]) => ({ value, label }))} />}
    </FilterBar>
  );

  const toggle = (
    <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
      {(["board", "list"] as const).map((v) => (
        <Link key={v} href={withParams("/opportunities", sp, { view: v, page: undefined })} className={clsx("rounded-md px-3 py-1", view === v ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100")}>
          {v === "board" ? "看板" : "列表"}
        </Link>
      ))}
    </div>
  );

  const totalForecast = rows.reduce((a, r) => a + r.forecast, 0);
  const totalAmount = rows.reduce((a, r) => a + r.amount, 0);
  const header = (
    <PageHeader
      title={view === "list" ? "商機列表" : "商機看板"}
      subtitle={`${rows.length} 筆・總金額 ${formatCurrency(totalAmount)}・加權預估營收 ${formatCurrency(totalForecast)}${s.role === "REP" ? "（僅顯示您負責的商機）" : ""}`}
      actions={<>{toggle}
        <OppBatchPaste customers={opts.customers} products={opts.products} stages={opts.stages} />
        <OppCreate customers={opts.customers} products={opts.products} stages={opts.stages} users={opts.users} canPickOwner={seesAll(s)} defaultOpen={openNew || !!copyFrom} defaults={copyFrom ? { ...copyFrom } : undefined} title={copyFrom ? "複製商機" : "新增商機"} /></>}
    />
  );
  const staleBar = seesAll(s) && staleCount > 0 ? (
    <details className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600">
      <summary className="cursor-pointer select-none">{staleCount} 筆評估中或更早階段、超過 90 天未更新，可批次轉為 Fail</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-slate-500">只會處理您權限範圍內的商機，原因記為「{STALE_REASON}」，並寫入階段異動與稽核紀錄。系統不會在背景自動執行。</p>
        <FormModal trigger="批次轉為 Fail" title="90 天未更新商機批次轉為 Fail" action={closeStaleOpportunities} submitLabel="確認轉為 Fail" triggerClassName="btn-secondary">
          <p className="text-sm text-slate-600">會把「Pending」或更早階段且超過 90 天未更新的商機轉為「Fail」。</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required /> 我確認要批次結案</label>
        </FormModal>
      </div>
    </details>
  ) : null;
  const legend = view === "board" ? (
    <div className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
        {STAGE_LEGEND.map((s) => (
          <span key={s.code}><span className="font-semibold text-slate-700">{s.code}</span> {s.short}</span>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-400">拖曳卡片即可切換階段；轉為 Fail（結案失敗）時需填寫原因。</p>
    </div>
  ) : null;

  if (view === "board") {
    return (
      <div>
        {header}
        {legend}
        {filterBar}
        {staleBar}
        <Kanban
          stages={opts.stages.map((st) => ({ id: st.id, name: st.name, color: st.color, probability: st.probability, isLost: st.isLost }))}
          initial={rows.map((o) => ({
            id: o.id, customer: o.customer.name, isDemo: o.isDemo, model: o.product.model, application: o.application ?? "", qty: o.qty, price: o.price,
            closeMonth: o.closeMonth, owner: o.owner.name, stageId: o.stageId, probability: prob.get(o.stageId) ?? 0,
          }))}
        />
      </div>
    );
  }

  const cmp: Record<string, (a: (typeof rows)[0], b: (typeof rows)[0]) => number> = {
    closeMonth: (a, b) => a.closeMonth.localeCompare(b.closeMonth),
    forecast: (a, b) => b.forecast - a.forecast,
    amount: (a, b) => b.amount - a.amount,
    updated: (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
  };
  const sorted = [...rows].sort(cmp[sort]);
  const page = Math.min(MAX_PAGE, Math.max(1, parseInt(sp1(sp, "page") || "1", 10) || 1));
  const slice = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const stageName = new Map(opts.stages.map((st) => [st.id, st]));
  return (
    <div>
      {header}
      {filterBar}
      {staleBar}
      <OppListBatch
        rows={slice.map((o) => ({ ...o, application: o.application, monthly: o.monthly }))}
        stages={opts.stages}
        users={opts.users}
        canTransfer={seesAll(s)}
      />
      <Pagination base="/opportunities" sp={sp} page={page} total={sorted.length} />
    </div>
  );
}
