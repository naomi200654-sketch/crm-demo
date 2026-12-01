import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { PageHeader, Empty } from "@/components/server-ui";
import { FilterBar, FilterSelect } from "@/components/list-ui";
import { sp1, type SP } from "@/lib/query";
import { calcLineTotal, formatCurrency } from "@/lib/format";
import { REGION_LABEL, type RegionFilter } from "@/lib/constants";
import { loadForecastRows, pivot, sumForecast } from "@/lib/forecast";
import ForecastChart from "@/components/forecast/ForecastChart";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export default async function ForecastPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const globalRegion = await getRegionFilter(s);
  const rp = sp1(sp, "region");
  const region: RegionFilter = rp === "TW" || rp === "CN" || rp === "ALL" ? rp : globalRegion;
  const owner = seesAll(s) ? sp1(sp, "owner") : "";
  const dist = sp1(sp, "distributor");
  const from = MONTH.test(sp1(sp, "from")) ? sp1(sp, "from") : "";
  const to = MONTH.test(sp1(sp, "to")) ? sp1(sp, "to") : "";
  const monthWhere: Prisma.OpportunityWhereInput = from || to ? { closeMonth: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {};

  const and: Prisma.OpportunityWhereInput[] = [scope.opportunity(s, region), monthWhere];
  if (owner) and.push({ ownerId: owner });
  if (dist) and.push({ customer: dist === "direct" ? { distributorId: null } : { distributorId: dist } });

  const [rows, stages, users, distributors] = await Promise.all([
    loadForecastRows({ AND: and }),
    prisma.pipelineStage.findMany({ select: { id: true, name: true, probability: true }, orderBy: { sortOrder: "asc" } }),
    seesAll(s) ? prisma.user.findMany({ where: scope.user(s), select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    prisma.distributor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const pv = pivot(rows);
  const total = sumForecast(rows);
  // 圖表：前 7 大型號，其餘合併為「其他」
  const top = [...pv.models].sort((a, b) => pv.modelTotal(b) - pv.modelTotal(a)).slice(0, 7);
  const hasOther = pv.models.length > top.length;
  const series = hasOther ? [...top, "其他"] : top;
  const chartData = pv.months.map((m) => {
    const o: Record<string, string | number> = { month: m.replace("-", "/") };
    for (const p of top) o[p] = Math.round(pv.get(m, p));
    if (hasOther) o["其他"] = Math.round(pv.models.filter((p) => !top.includes(p)).reduce((a, p) => a + pv.get(m, p), 0));
    return o;
  });
  const byStage = stages.map((st) => {
    const r = rows.filter((x) => x.stageId === st.id);
    return { ...st, count: r.length, amount: r.reduce((a, x) => a + calcLineTotal(x.price, x.qty), 0), forecast: sumForecast(r) };
  });

  // REP：全處彙總（僅數字；不含客戶/產品/業務明細）
  let division: null | { total: number; months: [string, number][]; stages: { name: string; probability: number; forecast: number }[] } = null;
  if (s.role === "REP") {
    const divRows = await loadForecastRows({ AND: [region === "ALL" ? {} : { customer: { region } }, monthWhere] });
    const m = new Map<string, number>();
    for (const r of divRows) m.set(r.closeMonth, (m.get(r.closeMonth) ?? 0) + r.forecast);
    division = {
      total: sumForecast(divRows),
      months: [...m.entries()].sort(([a], [b]) => a.localeCompare(b)),
      stages: stages.map((st) => ({ name: st.name, probability: st.probability, forecast: sumForecast(divRows.filter((r) => r.stageId === st.id)) })),
    };
  }

  return (
    <div className="space-y-5">
      <PageHeader title="預估營收" subtitle="加權預估營收 = 數量 × 單價 × 階段機率，依預計量產月與產品彙總" />
      <FilterBar reset="/forecast">
        <div className="min-w-[8rem]">
          <label className="label">區域</label>
          <select name="region" defaultValue={region} className="input">
            {(["ALL", "TW", "CN"] as const).map((r) => <option key={r} value={r}>{REGION_LABEL[r]}</option>)}
          </select>
        </div>
        {seesAll(s) && <FilterSelect name="owner" label="業務" value={owner} options={users.map((u) => ({ value: u.id, label: u.name }))} />}
        <FilterSelect name="distributor" label="代理商" value={dist} options={[{ value: "direct", label: "直銷" }, ...distributors.map((d) => ({ value: d.id, label: d.name }))]} />
        <div><label className="label">起（月）</label><input type="month" name="from" defaultValue={from} className="input" /></div>
        <div><label className="label">迄（月）</label><input type="month" name="to" defaultValue={to} className="input" /></div>
      </FilterBar>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-slate-500">{s.role === "REP" ? "我的加權預估營收" : "加權預估營收"}</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatCurrency(total)}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">商機數</p><p className="mt-1 text-2xl font-bold tabular-nums">{rows.length}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">未加權總額</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatCurrency(rows.reduce((a, r) => a + calcLineTotal(r.price, r.qty), 0))}</p></div>
      </div>

      {division && (
        <div className="card p-4">
          <p className="card-title">全處加權預估營收彙總（僅彙總數字）</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{formatCurrency(division.total)}</p>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <table className="w-full text-sm"><thead><tr><th className="th">預計量產月</th><th className="th text-right">加權預估營收</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{division.months.map(([m, v]) => <tr key={m}><td className="td">{m.replace("-", "/")}</td><td className="td text-right tabular-nums">{formatCurrency(v)}</td></tr>)}</tbody></table>
            <table className="w-full text-sm"><thead><tr><th className="th">階段</th><th className="th text-right">加權預估營收</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{division.stages.map((st) => <tr key={st.name}><td className="td">{st.name}（{st.probability}%）</td><td className="td text-right tabular-nums">{formatCurrency(st.forecast)}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}

      <div className="card p-4">
        <p className="card-title mb-2">各月加權預估營收（依產品堆疊）</p>
        {rows.length ? <ForecastChart data={chartData} series={series} /> : <Empty>沒有符合條件的商機</Empty>}
      </div>

      <div className="card overflow-x-auto">
        <p className="card-title border-b border-slate-100 px-4 py-3">樞紐表：預計量產月 × 產品型號</p>
        {rows.length ? (
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr><th className="th">量產月</th>{pv.models.map((p) => <th key={p} className="th text-right">{p}</th>)}<th className="th text-right">合計</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pv.months.map((m) => (
                <tr key={m}>
                  <td className="td font-medium">{m.replace("-", "/")}</td>
                  {pv.models.map((p) => <td key={p} className="td text-right tabular-nums text-slate-700">{pv.get(m, p) ? formatCurrency(pv.get(m, p)) : "—"}</td>)}
                  <td className="td text-right font-semibold tabular-nums">{formatCurrency(pv.monthTotal(m))}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <td className="td">合計</td>
                {pv.models.map((p) => <td key={p} className="td text-right tabular-nums">{formatCurrency(pv.modelTotal(p))}</td>)}
                <td className="td text-right tabular-nums">{formatCurrency(total)}</td>
              </tr>
            </tbody>
          </table>
        ) : <Empty>沒有資料</Empty>}
      </div>

      <div className="card overflow-x-auto">
        <p className="card-title border-b border-slate-100 px-4 py-3">依階段彙總</p>
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">階段</th><th className="th text-right">機率</th><th className="th text-right">商機數</th><th className="th text-right">未加權</th><th className="th text-right">加權預估營收</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {byStage.map((st) => (
              <tr key={st.id}><td className="td">{st.name}</td><td className="td text-right">{st.probability}%</td><td className="td text-right tabular-nums">{st.count}</td><td className="td text-right tabular-nums">{formatCurrency(st.amount)}</td><td className="td text-right font-medium tabular-nums">{formatCurrency(st.forecast)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
