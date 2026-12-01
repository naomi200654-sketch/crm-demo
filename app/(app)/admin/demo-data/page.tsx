import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { buildDemoReport, planDemoPurge } from "@/lib/demo-data";
import { formatDateTime, formatNumber } from "@/lib/format";
import { PageHeader, Tag, Empty } from "@/components/server-ui";

export const dynamic = "force-dynamic";

export default async function AdminDemoDataPage() {
  await requireAdmin();

  const report = await buildDemoReport(prisma);
  const plan = planDemoPurge(report);
  const totalDemo = report.tables.reduce((sum, t) => sum + t.demoCount, 0);
  const totalRows = report.tables.reduce((sum, t) => sum + t.totalCount, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="範例資料"
        subtitle={`乾跑盤點時間：${formatDateTime(new Date(report.generatedAt))}・僅供清查與評估，不提供刪除動作`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone="gray">範例筆數 {formatNumber(totalDemo)} / 總計 {formatNumber(totalRows)}</Tag>
            <Tag tone={report.blockers.length > 0 ? "red" : "green"}>
              阻擋項目 {report.blockers.length}
            </Tag>
          </div>
        }
      />

      {/* 明確乾跑警示橫幅 */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <div className="font-semibold">目前只是乾跑報告，不會刪除；清除需處長核准</div>
        <p className="mt-1 text-xs leading-relaxed text-amber-800">
          本頁僅以唯讀查詢統計範例資料範圍、非範例資料引用阻擋與建議刪除順序。正式清除前必須取得處長核准，並先執行{" "}
          <code className="rounded bg-amber-100 px-1 font-mono">npm run backup</code> 備份資料庫。
        </p>
      </div>

      {/* 1. 各資料表範例筆數統計 */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">各資料表範例筆數統計</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            依範例命名標記「（範例）」、範例代理商代碼（D-XX-TW / D-XX-CN）、範例信箱（@demo.tw / @demo.local / @example.invalid）、seed 虛構型號與關聯從屬判定。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className="th">資料表</th>
                <th className="th">說明</th>
                <th className="th text-right">範例筆數</th>
                <th className="th text-right">總筆數</th>
                <th className="th text-right">範例佔比</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.tables.map((t) => {
                const pct = t.totalCount > 0 ? `${Math.round((t.demoCount / t.totalCount) * 100)}%` : "—";
                return (
                  <tr key={t.table} className="hover:bg-slate-50">
                    <td className="td font-mono text-xs text-slate-700">{t.table}</td>
                    <td className="td font-medium text-slate-800">{t.label}</td>
                    <td className="td text-right tabular-nums">
                      {t.demoCount > 0 ? (
                        <Tag tone="amber">{formatNumber(t.demoCount)}</Tag>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="td text-right tabular-nums text-slate-600">{formatNumber(t.totalCount)}</td>
                    <td className="td text-right tabular-nums text-xs text-slate-500">{pct}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. 阻擋項目 */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">阻擋項目（非範例資料引用到範例實體）</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            僅顯示資料表、欄位、受影響筆數與最多 20 筆記錄 ID，不顯示客戶名稱或其他機密內容。
          </p>
        </div>
        {report.blockers.length === 0 ? (
          <Empty>目前無阻擋項目，沒有非範例資料引用到範例實體。</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr>
                  <th className="th">資料表</th>
                  <th className="th">引用欄位</th>
                  <th className="th text-right">筆數</th>
                  <th className="th">說明</th>
                  <th className="th">範例記錄 ID（最多 20 筆）</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.blockers.map((b) => (
                  <tr key={`${b.table}.${b.field}`} className="hover:bg-slate-50">
                    <td className="td whitespace-nowrap font-mono text-xs text-slate-700">{b.table}</td>
                    <td className="td whitespace-nowrap font-mono text-xs text-slate-700">{b.field}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">
                      <Tag tone="red">{formatNumber(b.count)}</Tag>
                    </td>
                    <td className="td text-xs text-slate-600">{b.note ?? "—"}</td>
                    <td className="td max-w-md font-mono text-[11px] text-slate-500">
                      <span className="break-all">{b.sampleIds.join(", ")}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. 建議刪除順序（由子到父） */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">建議清除順序（依外鍵相依由子到父）</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            僅供未來核准清除時參考；CLI 可先執行 <code className="rounded bg-slate-200/70 px-1">npm run demo:purge:dry</code> 檢視乾跑結果。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className="th w-16 text-right">順序</th>
                <th className="th">資料表</th>
                <th className="th">說明</th>
                <th className="th text-right">範例筆數</th>
                <th className="th">相依與注意事項</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.map((step) => (
                <tr key={step.table} className="hover:bg-slate-50">
                  <td className="td text-right font-mono text-xs text-slate-500">{step.order}</td>
                  <td className="td whitespace-nowrap font-mono text-xs text-slate-700">{step.table}</td>
                  <td className="td whitespace-nowrap font-medium text-slate-800">{step.label}</td>
                  <td className="td whitespace-nowrap text-right tabular-nums">
                    {step.demoCount > 0 ? (
                      <Tag tone="gray">{formatNumber(step.demoCount)}</Tag>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="td text-xs text-slate-600">{step.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. 補充說明 */}
      {report.notes.length > 0 && (
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-slate-800">說明事項</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
            {report.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
