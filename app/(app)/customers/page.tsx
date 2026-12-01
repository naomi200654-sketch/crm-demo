import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope, seesAll } from "@/lib/scope";
import { pageOf, sp1, type SP } from "@/lib/query";
import { CUSTOMER_STATUS_LABEL, CUSTOMER_STATUS_TONE, REGION_LABEL, TIERS } from "@/lib/constants";
import { PageHeader, RegionBadge, Tag, Empty } from "@/components/server-ui";
import { isDemoCustomer } from "@/lib/demo-data";
import { SOURCE_FILTER_OPTIONS, sourceTag, sourceWhere } from "@/lib/data-source";
import { FilterBar, FilterSearch, FilterSelect, Pagination } from "@/components/list-ui";
import { CustomerFormModal } from "@/components/customers/forms";

export const dynamic = "force-dynamic";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const rf = await getRegionFilter(s);
  const q = sp1(sp, "q"), region = sp1(sp, "region"), tier = sp1(sp, "tier"), status = sp1(sp, "status");
  const dist = sp1(sp, "distributor"), owner = seesAll(s) ? sp1(sp, "owner") : "";
  const { page, skip, take } = pageOf(sp);
  const srcF = sp1(sp, "src");

  const filters: Prisma.CustomerWhereInput[] = [scope.customer(s, rf)];
  if (q) filters.push({ OR: [{ name: { contains: q } }, { nameZh: { contains: q } }, { contact: { contains: q } }, { aliases: { some: { alias: { contains: q } } } }] });
  if (region === "TW" || region === "CN") filters.push({ region });
  if ((TIERS as readonly string[]).includes(tier)) filters.push({ tier });
  if (status in CUSTOMER_STATUS_LABEL) filters.push({ status });
  if (dist === "direct") filters.push({ distributorId: null });
  else if (dist) filters.push({ distributorId: dist });
  if (owner) filters.push({ ownerId: owner });
  const srcW = sourceWhere(srcF);
  if (srcW) filters.push(srcW as Prisma.CustomerWhereInput);
  const where: Prisma.CustomerWhereInput = { AND: filters };

  const [rows, total, distributors, owners] = await Promise.all([
    prisma.customer.findMany({
      where, orderBy: [{ tier: "asc" }, { name: "asc" }], skip, take,
      select: { id: true, name: true, nameZh: true, region: true, tier: true, status: true, contact: true, source: true, possibleDuplicate: true, distributor: { select: { name: true } }, owner: { select: { name: true } } },
    }),
    prisma.customer.count({ where }),
    prisma.distributor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: scope.user(s), select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const ownerOpts = seesAll(s) ? owners : null;
  const myOwners = s.role === "REP" ? [{ id: s.userId, name: s.name }] : owners;

  return (
    <div>
      <PageHeader
        title="客戶"
        subtitle={s.role === "REP" ? "僅顯示您負責的客戶" : "全業務處客戶主檔"}
        actions={<CustomerFormModal label="新增客戶" distributors={distributors} owners={s.role === "REP" ? null : myOwners} defaults={{ ownerId: s.userId }} />}
      />
      <FilterBar reset="/customers">
        <FilterSearch value={q} placeholder="名稱（英/中）或聯絡窗口" />
        <FilterSelect name="src" label="資料來源" value={srcF} options={SOURCE_FILTER_OPTIONS} />
        <FilterSelect name="region" label="區域" value={region} options={(["TW", "CN"] as const).map((r) => ({ value: r, label: REGION_LABEL[r] }))} />
        <FilterSelect name="tier" label="等級" value={tier} options={TIERS.map((t) => ({ value: t, label: t }))} />
        <FilterSelect name="status" label="狀態" value={status} options={Object.entries(CUSTOMER_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
        <FilterSelect name="distributor" label="代理商" value={dist} options={[{ value: "direct", label: "（直銷）" }, ...distributors.map((d) => ({ value: d.id, label: d.name }))]} />
        {ownerOpts && <FilterSelect name="owner" label="負責業務" value={owner} options={ownerOpts.map((o) => ({ value: o.id, label: o.name }))} />}
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr><th className="th">客戶</th><th className="th">區域</th><th className="th">代理商</th><th className="th">等級</th><th className="th">狀態</th><th className="th">聯絡窗口</th><th className="th">負責業務</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((c) => {
              const srcTag = sourceTag(c);
              const showDemoTag = isDemoCustomer(c) && srcTag.label !== "示範";
              return (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="td">
                    <Link href={`/customers/${c.id}`} className="font-medium text-brand-700 hover:underline">{c.name}</Link>
                    {showDemoTag && <> <Tag tone="gray">範例</Tag></>}
                    {" "}<Tag tone={srcTag.tone}>{srcTag.label}</Tag>{c.possibleDuplicate && <> <Tag tone="amber">疑似重複</Tag></>}
                    {c.nameZh && <div className="text-xs text-slate-500">{c.nameZh}</div>}
                  </td>
                  <td className="td"><RegionBadge region={c.region} /></td>
                  <td className="td">{c.distributor?.name ?? <span className="text-slate-400">直銷</span>}</td>
                  <td className="td"><Tag tone={c.tier === "A" ? "red" : c.tier === "B" ? "amber" : "gray"}>{c.tier}</Tag></td>
                  <td className="td"><Tag tone={CUSTOMER_STATUS_TONE[c.status as keyof typeof CUSTOMER_STATUS_TONE] ?? "gray"}>{CUSTOMER_STATUS_LABEL[c.status] ?? c.status}</Tag></td>
                  <td className="td text-slate-600">{c.contact ?? "—"}</td>
                  <td className="td">{c.owner.name}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>沒有符合條件的客戶</Empty>}
      </div>
      <Pagination base="/customers" sp={sp} page={page} total={total} />
    </div>
  );
}
