import path from "node:path";
import { requireAdmin } from "@/lib/session";
import { importRoot, buildPlan, STATUS_LABEL, type Status } from "@/lib/documents/import";
import { loadImportRows } from "@/lib/documents/import-source";
import { DOC_TYPE_LABEL, type DocType } from "@/lib/documents/types";
import { PageHeader, Tag, Empty } from "@/components/server-ui";
import { ImportApply } from "@/components/documents/ImportApply";
import { applyDocumentImport } from "@/app/actions/document-import";
import { sp1, type SP } from "@/lib/query";

export const dynamic = "force-dynamic";
const TONE: Record<Status, "green" | "gray" | "amber" | "red"> = { READY: "green", SKIP_NO_ATTACHMENT: "gray", MISSING_DISTRIBUTOR: "amber", BAD_EXT: "red", BAD_CONTENT: "red", MISSING_FILE: "red", BAD_PATH: "red", BAD_PERIOD: "red", BAD_TYPE: "red", DUP_DB: "gray", DUP_BATCH: "gray" };

export default async function DocumentImportPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const dir = sp1(sp, "dir").slice(0, 200), map = sp1(sp, "map").slice(0, 200);
  let plan: Awaited<ReturnType<typeof buildPlan>> | null = null, mode = "", err = "";
  try {
    const src = await loadImportRows(dir, map);
    mode = src.mode;
    plan = await buildPlan(src.rows, src.root);
  } catch (e) { err = e instanceof Error ? e.message : "無法讀取來源"; }
  return (
    <div className="space-y-4">
      <PageHeader title="文件批次匯入" subtitle={`預設只預覽；匯入資料夾：${importRoot()}（環境變數 DOC_IMPORT_ROOT）`} />
      <form method="get" className="card flex flex-wrap items-end gap-3 p-3">
        <div className="min-w-[14rem] flex-1"><label className="label">子資料夾（空白 = 讀取 inventory.csv）</label><input name="dir" defaultValue={dir} className="input" placeholder="例：Nanhang" /></div>
        <div className="min-w-[14rem] flex-1"><label className="label">mapping.csv（相對匯入資料夾；空白 = 依檔名規則建議）</label><input name="map" defaultValue={map} className="input" placeholder="mapping.csv" /></div>
        <button className="btn-primary">重新預覽</button>
      </form>
      {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {plan && (
        <>
          <section className="card p-4">
            <h2 className="card-title mb-2">預覽統計（{mode === "inventory" ? "inventory.csv" : mode === "mapping" ? "mapping.csv" : "依檔名規則建議"}）</h2>
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="badge bg-slate-100">總列數 {plan.stats.total}</span>
              {(Object.keys(STATUS_LABEL) as Status[]).filter((k) => plan!.stats[k]).map((k) => <Tag key={k} tone={TONE[k]}>{STATUS_LABEL[k]} {plan!.stats[k]}</Tag>)}
              <span className="badge bg-amber-50 text-amber-800">期間待確認 {plan.stats.periodPending}</span>
              <span className="badge bg-red-50 text-red-700">僅內部 {plan.stats.internalOnly}</span>
            </div>
            {mode !== "suggest" && <div className="mt-4"><ImportApply action={applyDocumentImport} dir={dir} map={map} ready={plan.stats.READY ?? 0} /></div>}
            {mode === "suggest" && <p className="mt-3 text-sm text-slate-600">依檔名規則的建議僅供預覽；請用 CLI <code className="rounded bg-slate-100 px-1">npm run import:docs -- --dir … </code> 產出 mapping-template.csv，確認後再以 mapping.csv 匯入。</p>}
          </section>
          <section className="card overflow-x-auto">
            <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">狀態</th><th className="th">代理商</th><th className="th">類型</th><th className="th">期間</th><th className="th">可見性</th><th className="th">檔案</th><th className="th">說明</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {plan.items.map((i, n) => (
                  <tr key={n}>
                    <td className="td"><Tag tone={TONE[i.status]}>{STATUS_LABEL[i.status]}</Tag></td>
                    <td className="td text-xs">{i.distributorLabel}</td>
                    <td className="td">{DOC_TYPE_LABEL[i.type as DocType] ?? i.type}</td>
                    <td className="td">{i.period ?? "—"}{i.periodPending && <span className="ml-1"><Tag tone="amber">待確認</Tag></span>}</td>
                    <td className="td text-xs">{i.visibility === "INTERNAL_ONLY" ? "僅內部" : "代理商可見"}</td>
                    <td className="td max-w-xs truncate text-xs" title={path.basename(i.file)}>{path.basename(i.file) || "—"}</td>
                    <td className="td text-xs text-slate-500">{i.detail}</td>
                  </tr>
                ))}
              </tbody></table>
            {plan.items.length === 0 && <Empty>沒有資料</Empty>}
          </section>
        </>
      )}
    </div>
  );
}
