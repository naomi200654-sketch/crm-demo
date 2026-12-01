import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/server-ui";
import { formatDate } from "@/lib/format";
import { IMPORT_TYPES, type ImportType } from "@/lib/import/run";
import DataImport from "@/components/admin/DataImport";
import { dataImportAction, saveFxRateAction } from "@/app/actions/data-import";
import { getFxRate } from "@/lib/settings";
import { FormModal } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DataImportPage() {
  await requireAdmin();
  const [batches, dists] = await Promise.all([
    prisma.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 15, select: { id: true, kind: true, fileName: true, report: true, createdAt: true, createdBy: { select: { name: true } } } }),
    prisma.distributor.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { code: true, name: true } }),
  ]);
  const fx = await getFxRate();
  const types = (Object.keys(IMPORT_TYPES) as ImportType[]).map((k) => ({ key: k, label: IMPORT_TYPES[k].label, dryRunOnly: !!IMPORT_TYPES[k].dryRunOnly }));
  return (
    <div className="space-y-4">
      <PageHeader title="資料匯入（CSV／XLSX）" subtitle="拖拉或貼上 Excel 多列 → 預覽（dry-run）與欄位對應 → 確認寫入。請先下載含範例的 Excel 範本。個人信箱一律不匯入；客戶窗口公司信箱預設不匯入。DTS／POS 目前只提供預覽。" />
      <section className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div><span className="font-semibold">TWD→USD 預算匯率：{fx}</span><span className="ml-2 text-slate-500">CRM 金額一律 USD；匯入 TWD 欄位時以此匯率換算</span></div>
        <FormModal trigger="調整匯率" title="調整 TWD→USD 預算匯率" action={saveFxRateAction} submitLabel="儲存">
          <input name="fx" type="number" step="0.0001" min={1} max={100} required defaultValue={fx} className="input" />
        </FormModal>
      </section>
      <DataImport action={dataImportAction} types={types} distributors={dists} />
      <section className="card p-4">
        <h2 className="card-title mb-2">範本下載</h2>
        <div className="flex flex-wrap gap-2 text-sm">
          {types.filter((t) => t.key !== "alias").map((t) => (
            <span key={t.key} className="inline-flex items-center gap-1">
              <a className="btn-primary btn-sm" href={`/admin/import/template?type=${t.key}&format=xlsx`}>{t.label}（Excel）</a>
              <a className="btn-ghost btn-sm" href={`/admin/import/template?type=${t.key}&format=csv`}>CSV</a>
            </span>
          ))}
        </div>
      </section>
      <section className="card overflow-x-auto">
        <h2 className="card-title border-b border-slate-100 px-4 py-3">最近匯入批次</h2>
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">時間</th><th className="th">類型</th><th className="th">檔案</th><th className="th">結果</th><th className="th">執行者</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{batches.map((b) => {
            let r: { created?: number; updated?: number; skipped?: number; errors?: number } = {};
            try { r = b.report ? JSON.parse(b.report) : {}; } catch { /* 舊格式 */ }
            return (
              <tr key={b.id}><td className="td text-xs">{formatDate(b.createdAt)}</td><td className="td">{IMPORT_TYPES[b.kind as ImportType]?.label ?? b.kind}</td>
                <td className="td max-w-xs truncate text-xs" title={b.fileName ?? ""}>{b.fileName ?? "—"}</td>
                <td className="td text-xs">{r.created !== undefined ? `新增 ${r.created}・更新 ${r.updated ?? 0}・略過 ${r.skipped ?? 0}・錯誤 ${r.errors ?? 0}` : "—"}</td>
                <td className="td text-xs">{b.createdBy.name}</td></tr>
            );
          })}</tbody></table>
      </section>
    </div>
  );
}
