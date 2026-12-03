import { requirePartner } from "@/lib/partner/tenant";
import { partnerDocsEnabled, PHASE1_DISABLED_MSG } from "@/lib/partner/features";
import { listPartnerDocuments } from "@/lib/documents/service";
import { DOC_TYPES, DOC_TYPE_LABEL, type DocType } from "@/lib/documents/types";
import { DocUploadForm } from "@/components/partner/forms";
import { logAudit } from "@/lib/audit";
import { formatDateTime } from "@/lib/format";
import { uploadDocumentAction } from "../actions";

export const dynamic = "force-dynamic";
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default async function DocumentsPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  if (!partnerDocsEnabled()) return <div className="space-y-4"><h1 className="text-xl font-bold text-slate-800">文件／報告專區</h1><p className="card p-6 text-sm text-slate-600">{PHASE1_DISABLED_MSG}</p></div>;
  const docs = await listPartnerDocuments(p);
  await logAudit(p.userId, "VIEW", "DistributorDocument", p.distributorId, { count: docs.length }, p.distributorId);
  const groups = new Map<string, Map<string, typeof docs>>();
  for (const d of docs) {
    const g = groups.get(d.type) ?? new Map();
    const k = d.period ?? "（未標期間）";
    g.set(k, [...(g.get(k) ?? []), d]);
    groups.set(d.type, g);
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">文件／報告專區</h1>
      <section className="card space-y-3 p-4">
        <h2 className="card-title">上傳報告</h2>
        <p className="text-xs text-slate-500">同一類型與期間重複上傳會自動成為新版本，舊版本保留。</p>
        <DocUploadForm action={uploadDocumentAction.bind(null, code)} types={DOC_TYPES.map((t) => [t, DOC_TYPE_LABEL[t]] as [string, string])} />
      </section>
      {[...groups.entries()].map(([type, periods]) => (
        <section key={type} className="card overflow-x-auto">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">{DOC_TYPE_LABEL[type as DocType] ?? type}</h2></div>
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">期間</th><th className="th">版本</th><th className="th">檔名</th><th className="th">大小</th><th className="th">上傳時間</th><th className="th">備註</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {[...periods.entries()].map(([period, list]) => list.map((d, i) => (
                <tr key={d.id}>
                  <td className="td">{i === 0 ? period : ""}</td><td className="td">v{d.version}{i === 0 && list.length > 1 ? "（最新）" : ""}</td>
                  <td className="td"><a className="font-medium text-brand-700 hover:underline" href={`/partner/${code}/documents/${d.id}/download`}>{d.originalName}</a></td>
                  <td className="td tabular-nums">{kb(d.size)}</td><td className="td">{formatDateTime(d.createdAt)}</td><td className="td text-xs">{d.note ?? ""}</td>
                </tr>
              )))}
            </tbody></table>
        </section>
      ))}
      {docs.length === 0 && <p className="card p-6 text-center text-sm text-slate-400">尚無文件</p>}
    </div>
  );
}
