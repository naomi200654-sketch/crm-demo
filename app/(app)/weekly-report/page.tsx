import Link from "next/link";
import { getRegionFilter, requireSession } from "@/lib/session";
import { buildDrafts, loadWeekly } from "@/lib/weekly";
import { sp1, type SP } from "@/lib/query";
import { PageHeader } from "@/components/server-ui";
import WeeklyDraft from "@/components/weekly/Draft";
import { ActionButton } from "@/components/ui";
import { saveWeeklySnapshot } from "@/app/actions/weekly";
import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function WeeklyReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const f = await getRegionFilter(s);
  const { week, owners } = await loadWeekly(s, f, sp1(sp, "week"));
  const drafts = buildDrafts(week.label, owners);
  const snaps = await prisma.reportSnapshot.findMany({ where: { kind: "WEEKLY", periodStart: week.start, createdById: s.userId }, orderBy: { createdAt: "desc" }, take: 5, select: { createdAt: true } });
  const sum = owners.reduce((a, o) => ({ v: a.v + o.visits.length, c: a.c + o.changes.length, o: a.o + o.overdue.length }), { v: 0, c: 0, o: 0 });
  return (
    <div>
      <PageHeader title="週報" subtitle={`${week.label}（週一至週日，Asia/Taipei）・拜訪 ${sum.v}・階段異動 ${sum.c}・逾期待辦 ${sum.o}`}
        actions={<>
          <Link className="btn-secondary" href={`/weekly-report?week=${week.prev}`}>上一週</Link>
          <Link className="btn-secondary" href="/weekly-report">本週</Link>
          <Link className="btn-secondary" href={`/weekly-report?week=${week.next}`}>下一週</Link>
          <ActionButton className="btn-secondary" action={saveWeeklySnapshot.bind(null, week.monday)}>存成快照</ActionButton>
          <form className="flex items-center gap-1"><input type="date" name="week" defaultValue={week.monday} className="input !w-auto" aria-label="選擇週次" /><button className="btn-primary">前往</button></form>
        </>} />
      <WeeklyDraft key={week.monday} drafts={drafts} week={week.monday} />
      {snaps.length > 0 && <p className="mt-3 text-xs text-slate-500">本週已存快照 {snaps.length} 份，最近一次 {formatDateTime(snaps[0].createdAt)}（供日後 AI 週報比對使用）</p>}
    </div>
  );
}
