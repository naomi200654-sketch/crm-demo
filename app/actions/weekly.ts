"use server";

import { getRegionFilter, requireSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { buildDrafts, loadWeekly } from "@/lib/weekly";
import { logAudit } from "@/lib/audit";
import { fail } from "@/lib/form";
import type { ActionResult } from "@/components/ui";

/** 複製／下載週報底稿時記錄 EXPORT */
export async function logWeeklyExport(week: string, how: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const w = /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : "invalid";
    await logAudit(s.userId, "EXPORT", "WeeklyReport", w, { how: how === "download" ? "download" : "copy" });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** [Phase 2 掛點] 把目前週報底稿存成 ReportSnapshot（kind=WEEKLY、generatedBy=USER）。伺服器端依權限重新產生內容，不信任 client 文字。 */
export async function saveWeeklySnapshot(week: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const f = await getRegionFilter(s);
    const { week: w, owners } = await loadWeekly(s, f, /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : undefined);
    const drafts = buildDrafts(w.label, owners);
    const content = drafts[0]?.text ?? `# 業務週報（${w.label}）\n\n（本週無資料）`;
    const snap = await prisma.reportSnapshot.create({
      data: { kind: "WEEKLY", periodStart: w.start, periodEnd: w.end, scope: JSON.stringify({ region: f, owner: s.role === "REP" ? s.userId : null }), contentMd: content, dataJson: JSON.stringify({ owners: owners.length }), generatedBy: "USER", createdById: s.userId },
    });
    await logAudit(s.userId, "CREATE", "ReportSnapshot", snap.id, { kind: "WEEKLY", week: w.monday });
    return { ok: true, message: `已存成快照（${w.label}）` };
  } catch (e) {
    return fail(e);
  }
}
