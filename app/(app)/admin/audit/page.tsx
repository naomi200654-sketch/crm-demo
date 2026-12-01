import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { AUDIT_ACTIONS } from "@/lib/constants";
import { formatDateTime, parseDateInput } from "@/lib/format";
import { sp1, withParams, type SP } from "@/lib/query";
import { PageHeader, Empty } from "@/components/server-ui";
import { FilterBar, FilterSelect } from "@/components/list-ui";
import Link from "next/link";
import { ALERT_LABEL, alertKinds, alertLogIds } from "@/lib/audit-alerts";

export const dynamic = "force-dynamic";
const PER = 50;

export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const user = sp1(sp, "user").slice(0, 40), action = sp1(sp, "action").slice(0, 30), table = sp1(sp, "table").slice(0, 40), rec = sp1(sp, "rec").slice(0, 40);
  const from = parseDateInput(sp1(sp, "from")), to = parseDateInput(sp1(sp, "to"));
  const page = Math.max(1, parseInt(sp1(sp, "page") || "1", 10) || 1);
  const onlyAlerts = sp1(sp, "alert") === "1";
  const alertIds = onlyAlerts ? await alertLogIds(30) : null;
  const where: Prisma.AuditLogWhereInput = {
    ...(alertIds ? { id: { in: alertIds } } : {}),
    ...(user ? { userId: user } : {}), ...(action ? { action } : {}), ...(table ? { tableName: table } : {}), ...(rec ? { recordId: rec } : {}),
    ...(from || to ? { time: { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + 86400000) } : {}) } } : {}),
  };
  const [total, logs, users, tables] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { time: "desc" }, skip: (page - 1) * PER, take: PER, select: { id: true, action: true, tableName: true, recordId: true, time: true, detail: true, distributorId: true, user: { select: { name: true, email: true, role: true } } } }),
    prisma.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.auditLog.groupBy({ by: ["tableName"], _count: { _all: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PER));
  return (
    <div>
      <PageHeader title="稽核紀錄" subtitle="只能新增，使用者不可修改或刪除；記錄檢視、修改、匯出、登入/失敗/鎖定、MFA 變更。告警：單次匯出 > 1000 列、非工作時間（Asia/Taipei 週一至五 08:00–20:00 以外）操作" />
      <FilterBar reset="/admin/audit">
        <FilterSelect name="user" label="使用者" value={user} options={users.map((u) => ({ value: u.id, label: u.name }))} />
        <FilterSelect name="action" label="動作" value={action} options={AUDIT_ACTIONS.map((a) => ({ value: a, label: a }))} />
        <FilterSelect name="table" label="資料表" value={table} options={tables.map((t) => ({ value: t.tableName, label: t.tableName }))} />
        <div><label className="label">告警（近 30 天）</label>
          <select name="alert" defaultValue={onlyAlerts ? "1" : ""} className="input"><option value="">全部</option><option value="1">只看告警（大量匯出／非工作時間）</option></select></div>
        <div><label className="label">記錄 ID</label><input name="rec" defaultValue={rec} className="input" /></div>
        <div><label className="label">起始日</label><input type="date" name="from" defaultValue={sp1(sp, "from")} className="input" /></div>
        <div><label className="label">結束日</label><input type="date" name="to" defaultValue={sp1(sp, "to")} className="input" /></div>
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">時間</th><th className="th">使用者</th><th className="th">動作</th><th className="th">資料表</th><th className="th">記錄 ID</th><th className="th">詳細</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="td whitespace-nowrap">{formatDateTime(l.time)}</td>
                <td className="td whitespace-nowrap">{l.user.name}{l.user.role === "DISTRIBUTOR" && <span className="badge ml-1 bg-indigo-100 text-indigo-700">代理商</span>}<div className="text-xs text-slate-400">{l.user.email}</div></td>
                <td className="td"><span className="badge bg-slate-100 text-slate-700">{l.action}</span>
                  {alertKinds(l).map((k) => <span key={k} className="badge ml-1 bg-red-100 text-red-700" title="稽核告警">⚠ {ALERT_LABEL[k]}</span>)}</td>
                <td className="td">{l.tableName}</td>
                <td className="td font-mono text-xs">{l.recordId}</td>
                <td className="td max-w-md text-xs">
                  {l.detail ? (l.detail.length > 60
                    ? <details><summary className="cursor-pointer text-brand-700">{l.detail.slice(0, 60)}…</summary><pre className="mt-1 whitespace-pre-wrap break-all">{l.detail}</pre></details>
                    : <span className="break-all">{l.detail}</span>) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.length === 0 && <Empty>沒有符合條件的紀錄</Empty>}
      </div>
      <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
        <span>共 {total} 筆・第 {page} / {pages} 頁</span>
        <div className="flex gap-2">
          {page > 1 ? <Link className="btn-secondary" href={withParams("/admin/audit", sp, { page: String(page - 1) })}>上一頁</Link> : <span className="btn-secondary opacity-40">上一頁</span>}
          {page < pages ? <Link className="btn-secondary" href={withParams("/admin/audit", sp, { page: String(page + 1) })}>下一頁</Link> : <span className="btn-secondary opacity-40">下一頁</span>}
        </div>
      </div>
    </div>
  );
}
