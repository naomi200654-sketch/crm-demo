import Link from "next/link";
import type { Prisma } from "@prisma/client";
import clsx from "clsx";
import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { pageOf, sp1, withParams, type SP } from "@/lib/query";
import { formatDate, toDateInput } from "@/lib/format";
import { VISIT_KIND_LABEL } from "@/lib/constants";
import { todayStart } from "@/lib/dashboard";
import { PageHeader, Tag, Empty } from "@/components/server-ui";
import { FilterBar, FilterSearch, FilterSelect, Pagination } from "@/components/list-ui";
import { DoneToggle, VisitCreate, VisitDelete, VisitEdit } from "@/components/visits/forms";

export const dynamic = "force-dynamic";

const TABS = [["all", "全部"], ["overdue", "逾期"], ["today", "今天"], ["upcoming", "未來待辦"], ["done", "已完成"]] as const;

export default async function VisitsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const f = await getRegionFilter(s);
  const view = TABS.some((t) => t[0] === sp1(sp, "view")) ? sp1(sp, "view") : "all";
  const kind = sp1(sp, "kind"), customerId = sp1(sp, "customerId"), owner = sp1(sp, "owner"), q = sp1(sp, "q");
  const today = todayStart();
  const tomorrow = new Date(today.getTime() + 86400000);

  const and: Prisma.VisitWhereInput[] = [scope.visit(s, f)];
  if (view === "overdue") and.push({ done: false, due: { lt: today } });
  if (view === "today") and.push({ done: false, due: { gte: today, lt: tomorrow } });
  if (view === "upcoming") and.push({ done: false, due: { gte: tomorrow } });
  if (view === "done") and.push({ done: true });
  if (kind && kind in VISIT_KIND_LABEL) and.push({ kind });
  if (customerId) and.push({ customerId: customerId.slice(0, 40) });
  if (owner && seesAll(s)) and.push({ ownerId: owner.slice(0, 40) });
  if (q) and.push({ OR: [{ summary: { contains: q } }, { decision: { contains: q } }, { followUp: { contains: q } }, { customer: { name: { contains: q } } }, { customer: { nameZh: { contains: q } } }] });
  const where: Prisma.VisitWhereInput = { AND: and };
  const { page, skip, take } = pageOf(sp);

  const [total, visits, customers, owners] = await Promise.all([
    prisma.visit.count({ where }),
    prisma.visit.findMany({
      where, skip, take, orderBy: view === "done" ? { date: "desc" } : [{ done: "asc" }, { due: "asc" }, { date: "desc" }],
      select: { id: true, date: true, kind: true, summary: true, decision: true, followUp: true, due: true, done: true, customerId: true, ownerId: true, customer: { select: { name: true, nameZh: true } }, owner: { select: { name: true } } },
    }),
    prisma.customer.findMany({ where: scope.customer(s, "ALL"), orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, nameZh: true } }),
    seesAll(s) ? prisma.user.findMany({ where: scope.user(s), orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve(null),
  ]);
  const custOpts = customers.map((c) => ({ value: c.id, label: c.nameZh ? `${c.name}｜${c.nameZh}` : c.name }));
  const ownerOpts = owners?.map((o) => ({ value: o.id, label: o.name })) ?? null;
  const base = "/visits";
  const hidden = { view: view === "all" ? "" : view };

  return (
    <div>
      <PageHeader title="客戶拜訪" subtitle="記錄拜訪、決議與待辦事項；逾期未完成以紅色標示"
        actions={<VisitCreate customers={custOpts} owners={ownerOpts} defaults={{ date: toDateInput(new Date()), customerId }} />} />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {TABS.map(([k, l]) => (
          <Link key={k} href={withParams(base, sp, { view: k === "all" ? undefined : k, page: undefined })}
            className={clsx("rounded-lg px-3 py-1.5 text-sm", view === k ? (k === "overdue" ? "bg-red-600 text-white" : "bg-brand-600 text-white") : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}>{l}</Link>
        ))}
      </div>
      <FilterBar reset={base} extraHidden={hidden}>
        <FilterSearch value={q} placeholder="摘要、決議、待辦、客戶…" />
        <FilterSelect name="kind" label="方式" value={kind} options={Object.entries(VISIT_KIND_LABEL).map(([value, label]) => ({ value, label }))} />
        <FilterSelect name="customerId" label="客戶" value={customerId} options={custOpts} />
        {ownerOpts && <FilterSelect name="owner" label="業務" value={owner} options={ownerOpts} />}
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr><th className="th w-10">完成</th><th className="th">日期</th><th className="th">客戶</th><th className="th">方式</th><th className="th">內容摘要 / 決議</th><th className="th">待辦事項</th><th className="th">到期日</th>{seesAll(s) && <th className="th">業務</th>}<th className="th" /></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visits.map((v) => {
              const overdue = !v.done && v.due != null && v.due < today;
              return (
                <tr key={v.id} className={clsx(overdue && "bg-red-50")}>
                  <td className="td"><DoneToggle id={v.id} done={v.done} /></td>
                  <td className="td whitespace-nowrap">{formatDate(v.date)}</td>
                  <td className="td"><Link href={`/customers/${v.customerId}`} className="text-brand-700 hover:underline">{v.customer.name}</Link>{v.customer.nameZh && <div className="text-xs text-slate-500">{v.customer.nameZh}</div>}</td>
                  <td className="td"><Tag>{VISIT_KIND_LABEL[v.kind] ?? v.kind}</Tag></td>
                  <td className="td max-w-sm"><div>{v.summary}</div>{v.decision && <div className="mt-0.5 text-xs text-slate-500">決議：{v.decision}</div>}</td>
                  <td className="td max-w-xs">{v.followUp ?? "—"}</td>
                  <td className={clsx("td whitespace-nowrap", overdue && "font-semibold text-red-700")}>
                    {v.due ? formatDate(v.due) : "—"}{overdue && <span className="badge ml-1 bg-red-600 text-white">逾期</span>}
                  </td>
                  {seesAll(s) && <td className="td whitespace-nowrap">{v.owner.name}</td>}
                  <td className="td whitespace-nowrap">
                    <VisitEdit d={{ id: v.id, customerId: v.customerId, date: toDateInput(v.date), kind: v.kind, summary: v.summary, decision: v.decision, followUp: v.followUp, due: toDateInput(v.due), done: v.done, ownerId: v.ownerId }} customers={custOpts} owners={ownerOpts} />
                    {seesAll(s) && <VisitDelete id={v.id} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visits.length === 0 && <Empty>沒有符合條件的紀錄</Empty>}
      </div>
      <Pagination base={base} sp={sp} page={page} total={total} />
    </div>
  );
}
