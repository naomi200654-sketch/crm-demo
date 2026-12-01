import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { sp1, withParams, type SP } from "@/lib/query";
import { parseParams, REPORT_TYPES, runReport } from "@/lib/reports";
import { PageHeader, Empty } from "@/components/server-ui";
import { FilterBar, FilterSelect } from "@/components/list-ui";
import { Download } from "lucide-react";

export const dynamic = "force-dynamic";
const MAX = 500;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const f = await getRegionFilter(s);
  const p = parseParams((k) => sp1(sp, k));
  const [result, stages, dists, users] = await Promise.all([
    runReport(s, f, p),
    prisma.pipelineStage.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    prisma.distributor.findMany({ where: scope.distributor(s, "ALL"), orderBy: { name: "asc" }, select: { id: true, name: true } }),
    seesAll(s) ? prisma.user.findMany({ where: scope.user(s), orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const exportHref = withParams("/api/reports/export", sp, {});
  const shown = result.rows.slice(0, MAX);
  const hasStage = p.type === "pipeline" || p.type === "forecast";
  return (
    <div>
      <PageHeader title="業績報表" subtitle={seesAll(s) ? "全業務處資料；匯出會寫入稽核紀錄" : "僅包含您自己負責的資料；匯出會寫入稽核紀錄"}
        actions={<a className="btn-primary" href={exportHref} download><Download size={15} />匯出 CSV</a>} />
      <FilterBar reset="/reports">
        <FilterSelect name="type" label="報表" value={p.type} all="商機管線明細" options={REPORT_TYPES.filter((t) => t[0] !== "pipeline").map(([value, label]) => ({ value, label }))} />
        <div><label className="label">起始日</label><input type="date" name="from" defaultValue={p.from} className="input" /></div>
        <div><label className="label">結束日</label><input type="date" name="to" defaultValue={p.to} className="input" /></div>
        <FilterSelect name="region" label="區域" value={p.region} all="依全域設定" options={[{ value: "TW", label: "台灣" }, { value: "CN", label: "中國大陸" }]} />
        {seesAll(s) && <FilterSelect name="owner" label="業務" value={p.owner} options={users.map((u) => ({ value: u.id, label: u.name }))} />}
        <FilterSelect name="distributor" label="代理商" value={p.distributor} options={dists.map((d) => ({ value: d.id, label: d.name }))} />
        {hasStage && <FilterSelect name="stage" label="階段" value={p.stage} options={stages.map((x) => ({ value: x.id, label: x.name }))} />}
      </FilterBar>
      <p className="mb-2 text-xs text-slate-500">日期區間：商機/Forecast 依預計量產月、報價訂單與拜訪依日期、客戶依建立日；推算庫存不受日期影響。</p>
      <div className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">{result.title}（共 {result.rows.length} 列{result.rows.length > MAX ? `，畫面僅顯示前 ${MAX} 列，CSV 為完整資料` : ""}）</div>
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr>{result.headers.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} className={`td ${typeof c === "number" ? "text-right tabular-nums" : ""}`}>{typeof c === "number" ? c.toLocaleString("en-US") : c}</td>)}</tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <Empty>沒有符合條件的資料</Empty>}
      </div>
    </div>
  );
}
