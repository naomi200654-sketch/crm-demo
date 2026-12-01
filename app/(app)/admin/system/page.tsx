import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import {
  IDLE_TIMEOUT_MS,
  IDLE_WARN_MS,
  LOCK_MS,
  LOCK_THRESHOLD,
  SESSION_ABSOLUTE_MS,
} from "@/lib/security/config";
import { checkProductionConfig, type ProdCheckItem } from "@/lib/security/prod-check";
import { PageHeader, Tag } from "@/components/server-ui";

export const dynamic = "force-dynamic";

const AUDIT_SUMMARY_ACTIONS = [
  { action: "LOGIN", label: "登入成功", tone: "green" as const },
  { action: "LOGIN_FAILED", label: "登入失敗", tone: "amber" as const },
  { action: "ACCOUNT_LOCKED", label: "帳號鎖定", tone: "red" as const },
  { action: "MFA_RESET", label: "重設 MFA", tone: "purple" as const },
  { action: "ACCESS_DENIED", label: "權限拒絕", tone: "red" as const },
] as const;

function statusBadge(item: ProdCheckItem) {
  if (item.ok) return <Tag tone="green">通過</Tag>;
  if (item.level === "error") return <Tag tone="red">未通過</Tag>;
  return <Tag tone="amber">警示</Tag>;
}

export default async function AdminSystemPage() {
  await requireAdmin();

  const checks = checkProductionConfig(process.env);
  const errorCount = checks.filter((c) => !c.ok && c.level === "error").length;
  const warnCount = checks.filter((c) => !c.ok && c.level === "warn").length;
  const passCount = checks.filter((c) => c.ok).length;

  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const grouped = await prisma.auditLog.groupBy({
    by: ["action"],
    where: {
      time: { gte: since7d },
      action: { in: AUDIT_SUMMARY_ACTIONS.map((a) => a.action) },
    },
    _count: { _all: true },
  });
  const countByAction = new Map<string, number>(
    grouped.map((g) => [g.action, g._count._all]),
  );

  const sessionParams = [
    {
      label: "閒置逾時時間",
      value: `${Math.round(IDLE_TIMEOUT_MS / 60_000)} 分鐘`,
      envKey: "SESSION_IDLE_MINUTES",
      range: "預設 30，允許範圍 5–240 分鐘",
    },
    {
      label: "閒置前端提醒",
      value: `${Math.round(IDLE_WARN_MS / 60_000)} 分鐘`,
      envKey: "自動計算",
      range: "閒置時間減 5 分鐘（最少 1 分鐘）",
    },
    {
      label: "Session 絕對期限",
      value: `${Math.round(SESSION_ABSOLUTE_MS / 3_600_000)} 小時`,
      envKey: "SESSION_ABSOLUTE_HOURS",
      range: "預設 12，允許範圍 1–24 小時",
    },
    {
      label: "登入失敗鎖定門檻",
      value: `${LOCK_THRESHOLD} 次`,
      envKey: "LOGIN_LOCK_THRESHOLD",
      range: "預設 5，允許範圍 3–10 次",
    },
    {
      label: "帳號鎖定時間",
      value: `${Math.round(LOCK_MS / 60_000)} 分鐘`,
      envKey: "LOGIN_LOCK_MINUTES",
      range: "預設 15，允許範圍 5–1440 分鐘",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="上線檢查"
        subtitle="檢查正式環境安全設定、目前 Session／鎖定參數與近 7 天資安稽核摘要（此頁面不顯示任何機密數值）"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone="green">通過 {passCount}</Tag>
            <Tag tone={errorCount > 0 ? "red" : "gray"}>未通過 {errorCount}</Tag>
            <Tag tone={warnCount > 0 ? "amber" : "gray"}>警示 {warnCount}</Tag>
          </div>
        }
      />

      {/* 1. 正式環境設定檢查 */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">正式環境設定檢查</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            紅色（未通過）為正式上線前必須修正項目；黃色（警示）為部署架構或檔案權限確認項目。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className="th">狀態</th>
                <th className="th">環境變數</th>
                <th className="th">檢查項目</th>
                <th className="th">層級</th>
                <th className="th">說明與建議</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {checks.map((item) => (
                <tr key={item.key} className="hover:bg-slate-50">
                  <td className="td whitespace-nowrap">{statusBadge(item)}</td>
                  <td className="td whitespace-nowrap font-mono text-xs text-slate-700">{item.key}</td>
                  <td className="td whitespace-nowrap font-medium text-slate-800">{item.label}</td>
                  <td className="td whitespace-nowrap">
                    <Tag tone={item.level === "error" ? "red" : "amber"}>
                      {item.level === "error" ? "必要" : "建議"}
                    </Tag>
                  </td>
                  <td className="td text-sm text-slate-600">{item.hint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Session 與登入鎖定參數 */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">目前 Session 與登入鎖定參數</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            修改環境變數後需重新啟動服務（例如 <code className="rounded bg-slate-200/70 px-1">pm2 restart sales-crm</code>）才會生效。
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className="th">參數</th>
                <th className="th">目前生效值</th>
                <th className="th">對應環境變數</th>
                <th className="th">預設與允許範圍</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sessionParams.map((p) => (
                <tr key={p.label}>
                  <td className="td font-medium text-slate-800">{p.label}</td>
                  <td className="td tabular-nums font-semibold text-slate-900">{p.value}</td>
                  <td className="td font-mono text-xs text-slate-600">{p.envKey}</td>
                  <td className="td text-xs text-slate-500">{p.range}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. 最近 7 天稽核摘要 */}
      <section className="card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">最近 7 天稽核摘要</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              統計近 7 天內主要驗證與存取控制事件筆數，點選可前往稽核紀錄頁檢視明細。
            </p>
          </div>
          <Link href="/admin/audit" className="btn-secondary btn-sm">
            檢視完整稽核紀錄
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {AUDIT_SUMMARY_ACTIONS.map((item) => {
            const count = countByAction.get(item.action) ?? 0;
            return (
              <Link
                key={item.action}
                href={`/admin/audit?action=${item.action}`}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 transition hover:border-brand-300 hover:bg-white"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600">{item.label}</span>
                  <Tag tone={count > 0 ? item.tone : "gray"}>{item.action}</Tag>
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{count}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">近 7 天事件數</div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
