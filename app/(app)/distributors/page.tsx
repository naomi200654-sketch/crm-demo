import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { pageOf, sp1, type SP } from "@/lib/query";
import { REGION_LABEL } from "@/lib/constants";
import { PageHeader, RegionBadge, Tag, Empty } from "@/components/server-ui";
import { SOURCE_FILTER_OPTIONS, sourceTag, sourceWhere } from "@/lib/data-source";
import { FilterBar, FilterSearch, FilterSelect, Pagination } from "@/components/list-ui";
import { DistributorFormModal } from "@/components/distributors/forms";

export const dynamic = "force-dynamic";

export default async function DistributorsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const rf = await getRegionFilter(s);
  const q = sp1(sp, "q"), region = sp1(sp, "region"), active = sp1(sp, "active");
  const { page, skip, take } = pageOf(sp);
  const srcF = sp1(sp, "src");

  const filters: Prisma.DistributorWhereInput[] = [scope.distributor(s, rf)];
  if (q) filters.push({ OR: [{ name: { contains: q } }, { code: { contains: q.toUpperCase() } }] });
  if (region === "TW" || region === "CN") filters.push({ region });
  if (active === "1") filters.push({ isActive: true });
  if (active === "0") filters.push({ isActive: false });
  const srcW = sourceWhere(srcF);
  if (srcW) filters.push(srcW as Prisma.DistributorWhereInput);
  const where: Prisma.DistributorWhereInput = { AND: filters };

  const [rows, total, owners] = await Promise.all([
    prisma.distributor.findMany({
      where, orderBy: [{ region: "asc" }, { name: "asc" }], skip, take,
      select: { id: true, name: true, code: true, region: true, isActive: true, source: true, ownerConfirmed: true, owner: { select: { name: true } }, _count: { select: { customers: true } } },
    }),
    prisma.distributor.count({ where }),
    seesAll(s) ? prisma.user.findMany({ where: scope.user(s), select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
  ]);

  return (
    <div>
      <PageHeader
        title="代理商"
        subtitle={s.role === "REP" ? "僅顯示您負責的代理商" : "全業務處代理商主檔"}
        actions={seesAll(s) ? <DistributorFormModal label="新增代理商" owners={owners} /> : undefined}
      />
      <FilterBar reset="/distributors">
        <FilterSearch value={q} placeholder="名稱或代碼" />
        <FilterSelect name="src" label="資料來源" value={srcF} options={SOURCE_FILTER_OPTIONS} />
        <FilterSelect name="region" label="區域" value={region} options={(["TW", "CN"] as const).map((r) => ({ value: r, label: REGION_LABEL[r] }))} />
        <FilterSelect name="active" label="狀態" value={active} options={[{ value: "1", label: "合作中" }, { value: "0", label: "停用" }]} />
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr><th className="th">代理商</th><th className="th">代碼</th><th className="th">區域</th><th className="th">負責業務</th><th className="th">客戶數</th><th className="th">狀態</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((d) => (
              <tr key={d.id} className="hover:bg-slate-50">
                <td className="td"><Link href={`/distributors/${d.id}`} className="font-medium text-brand-700 hover:underline">{d.name}</Link> <Tag tone={sourceTag(d).tone}>{sourceTag(d).label}</Tag>{!d.ownerConfirmed && d.source === "REFERENCE" && <> <Tag tone="amber">Owner／區域待處長確認</Tag></>}</td>
                <td className="td font-mono text-xs">{d.code}</td>
                <td className="td"><RegionBadge region={d.region} /></td>
                <td className="td">{d.owner?.name ?? <span className="text-slate-400">未指定</span>}</td>
                <td className="td tabular-nums">{d._count.customers}</td>
                <td className="td"><Tag tone={d.isActive ? "green" : "gray"}>{d.isActive ? "合作中" : "停用"}</Tag></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>沒有符合條件的代理商</Empty>}
      </div>
      <Pagination base="/distributors" sp={sp} page={page} total={total} />
    </div>
  );
}
