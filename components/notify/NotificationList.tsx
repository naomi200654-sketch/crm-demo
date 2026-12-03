import Link from "next/link";
import { formatDateTime } from "@/lib/format";

type N = { id: string; title: string; body: string | null; link: string | null; readAt: Date | null; createdAt: Date };

/** 通知列表（內部與代理商共用；只列出自己的通知） */
export default function NotificationList({ rows, markAll }: { rows: N[]; markAll: () => Promise<void> }) {
  const unread = rows.filter((r) => !r.readAt).length;
  return (
    <section className="card">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="card-title">通知（未讀 {unread}）</h2>
        {unread > 0 && <form action={markAll}><button className="btn-ghost btn-sm">全部標為已讀</button></form>}
      </div>
      <ul className="divide-y divide-slate-100">
        {rows.map((n) => (
          <li key={n.id} className={`px-4 py-3 text-sm ${n.readAt ? "text-slate-500" : "bg-brand-50/40"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={n.readAt ? "" : "font-semibold text-slate-800"}>{!n.readAt && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-brand-600" aria-label="未讀" />}{n.title}</span>
              <span className="text-xs text-slate-400">{formatDateTime(n.createdAt)}</span>
            </div>
            {n.body && <p className="mt-0.5 text-xs">{n.body}</p>}
            {n.link && <Link href={n.link} className="mt-1 inline-block text-xs text-brand-700 hover:underline">前往查看 →</Link>}
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">目前沒有通知</p>}
    </section>
  );
}
