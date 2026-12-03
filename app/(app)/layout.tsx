import { demoMode, IDLE_TIMEOUT_MS, IDLE_WARN_MS } from "@/lib/security/config";
import Shell from "@/components/Shell";
import { getRegionFilter, requireSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { scope } from "@/lib/scope";
import { parseDateInput, toDateInput } from "@/lib/format";
import { countUnread } from "@/lib/notify";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession(); // 代理商在此被導向 /partner
  const regionFilter = await getRegionFilter(s);
  const today = parseDateInput(toDateInput(new Date()))!;
  const [overdue, unread] = await Promise.all([
    prisma.visit.count({ where: { AND: [scope.visit(s, regionFilter), { done: false, due: { lt: today } }] } }),
    countUnread(s.userId),
  ]);
  return (
    <Shell user={{ id: s.userId, name: s.name, role: s.role, region: s.region, isDivisionHead: s.isDivisionHead, mfaEnabled: s.mfaEnabled || demoMode() /* 示範站不顯示 MFA 提醒條 */ }} regionFilter={regionFilter} overdue={overdue} unread={unread} idle={{ warnMs: IDLE_WARN_MS, outMs: IDLE_TIMEOUT_MS }}>
      {children}
    </Shell>
  );
}
