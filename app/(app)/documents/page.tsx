import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { scope } from "@/lib/scope";
import { internalDocWhere } from "@/lib/documents/service";
import { DOC_TYPES, DOC_TYPE_LABEL, VISIBILITIES, VIS_LABEL, type DocType } from "@/lib/documents/types";
import { PageHeader, Empty, Tag } from "@/components/server-ui";
import { FilterBar, FilterSelect } from "@/components/list-ui";
import { InternalUploadModal } from "@/components/documents/DocUploadInternal";
import { uploadInternalDocument } from "@/app/actions/documents";
import { sp1, type SP } from "@/lib/query";
import { logAudit } from "@/lib/audit";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const dist = sp1(sp, "dist").slice(0, 40), type = sp1(sp, "type").slice(0, 20), vis = sp1(sp, "vis").slice(0, 20);
  const where: Prisma.DistributorDocumentWhereInput = {
    AND: [
      internalDocWhere(s),
      dist === "internal" ? { distributorId: null } : dist ? { distributorId: dist } : {},
      (DOC_TYPES as readonly string[]).includes(type) ? { type } : {},
      (VISIBILITIES as readonly string[]).includes(vis) ? { visibility: vis } : {},
    ],
  };
  const [docs, dists] = await Promise.all([
    prisma.distributorDocument.findMany({
      where, orderBy: [{ createdAt: "desc" }], take: 200,
      select: { id: true, type: true, period: true, periodPending: true, version: true, originalName: true, size: true, visibility: true, uploadedVia: true, createdAt: true, distributor: { select: { name: true, code: true } }, uploadedBy: { select: { name: true } } },
    }),
    prisma.distributor.findMany({ where: scope.distributor(s), orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  await logAudit(s.userId, "VIEW", "DistributorDocument", "list", { count: docs.length });
  const head = s.role === "ADMIN" || s.role === "MANAGER";
  return (
    <div>
      <PageHeader
        title="文件中心" subtitle={head ? "全部代理商文件與「內部文件區」（僅內部）" : "您負責的代理商文件"}
        actions={head ? <InternalUploadModal label="上傳內部文件" forceInternal action={uploadInternalDocument.bind(null, null)} types={DOC_TYPES.map((t) => [t, DOC_TYPE_LABEL[t]] as [string, string])} /> : undefined}
      />
      <FilterBar reset="/documents">
        <FilterSelect name="dist" label="代理商" value={dist} options={[...(head ? [{ value: "internal", label: "（內部文件區）" }] : []), ...dists.map((d) => ({ value: d.id, label: d.name }))]} />
        <FilterSelect name="type" label="類型" value={type} options={DOC_TYPES.map((t) => ({ value: t, label: DOC_TYPE_LABEL[t] }))} />
        <FilterSelect name="vis" label="可見性" value={vis} options={VISIBILITIES.map((v) => ({ value: v, label: VIS_LABEL[v] }))} />
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full"><thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">代理商</th><th className="th">類型</th><th className="th">期間</th><th className="th">版本</th><th className="th">檔名</th><th className="th">大小</th><th className="th">可見性</th><th className="th">上傳</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="td">{d.distributor ? d.distributor.name : <span className="text-slate-400">（內部文件區）</span>}</td>
                <td className="td">{DOC_TYPE_LABEL[d.type as DocType] ?? d.type}</td>
                <td className="td">{d.period ?? "—"}{d.periodPending && <span className="ml-1"><Tag tone="amber">待確認</Tag></span>}</td>
                <td className="td">v{d.version}</td>
                <td className="td"><a className="font-medium text-brand-700 hover:underline" href={`/documents/${d.id}/download`}>{d.originalName}</a></td>
                <td className="td tabular-nums">{kb(d.size)}</td>
                <td className="td">{d.visibility === "INTERNAL_ONLY" ? <Tag tone="red">僅內部</Tag> : <Tag tone="green">代理商可見</Tag>}</td>
                <td className="td text-xs">{d.uploadedBy.name}・{d.uploadedVia}<div className="text-slate-400">{formatDateTime(d.createdAt)}</div></td>
              </tr>
            ))}
          </tbody></table>
        {docs.length === 0 && <Empty>沒有符合條件的文件</Empty>}
      </div>
    </div>
  );
}
