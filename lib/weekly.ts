import "server-only";
import { prisma } from "@/lib/prisma";
import { scope, type SessionUser } from "@/lib/scope";
import type { RegionFilter } from "@/lib/constants";
import { VISIT_KIND_LABEL } from "@/lib/constants";
import { formatDate, toDateInput } from "@/lib/format";
import { todayStart } from "@/lib/dashboard";

const DAY = 86400000;

/** 取得含 any 日期（YYYY-MM-DD，台北）的週一～週日範圍 */
export function weekRange(param?: string) {
  const base = param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : toDateInput(new Date());
  const [y, m, d] = base.split("-").map(Number);
  const u = new Date(Date.UTC(y, m - 1, d));
  if (isNaN(u.getTime())) return weekRange(undefined);
  const dow = u.getUTCDay();
  const mon = new Date(u.getTime() - ((dow + 6) % 7) * DAY);
  const str = (x: Date) => x.toISOString().slice(0, 10);
  const monday = str(mon), sunday = str(new Date(mon.getTime() + 6 * DAY));
  const start = new Date(`${monday}T00:00:00+08:00`);
  return {
    monday, sunday, start, end: new Date(start.getTime() + 7 * DAY),
    prev: str(new Date(mon.getTime() - 7 * DAY)), next: str(new Date(mon.getTime() + 7 * DAY)),
    label: `${monday.replace(/-/g, "/")} ～ ${sunday.replace(/-/g, "/")}`,
  };
}

export type WeekOwner = {
  ownerId: string; ownerName: string;
  visits: { date: Date; customer: string; kind: string; summary: string; decision: string | null; followUp: string | null; due: Date | null; done: boolean }[];
  changes: { at: Date; customer: string; product: string; from: string; to: string; reason: string | null }[];
  overdue: { customer: string; followUp: string; due: Date }[];
};

export async function loadWeekly(s: SessionUser, f: RegionFilter, weekParam?: string) {
  const w = weekRange(weekParam);
  const cutoff = new Date(Math.min(todayStart().getTime(), w.end.getTime()));
  const [visits, changes, overdue] = await Promise.all([
    prisma.visit.findMany({
      where: { AND: [scope.visit(s, f), { date: { gte: w.start, lt: w.end } }] }, orderBy: { date: "asc" },
      select: { date: true, kind: true, summary: true, decision: true, followUp: true, due: true, done: true, owner: { select: { id: true, name: true } }, customer: { select: { name: true } } },
    }),
    prisma.stageChange.findMany({
      where: { createdAt: { gte: w.start, lt: w.end }, opportunity: scope.opportunity(s, f) }, orderBy: { createdAt: "asc" },
      select: { createdAt: true, reason: true, fromStage: { select: { name: true } }, toStage: { select: { name: true } },
        opportunity: { select: { owner: { select: { id: true, name: true } }, customer: { select: { name: true } }, product: { select: { model: true } } } } },
    }),
    prisma.visit.findMany({
      where: { AND: [scope.visit(s, f), { done: false, due: { lt: cutoff } }] }, orderBy: { due: "asc" },
      select: { followUp: true, summary: true, due: true, owner: { select: { id: true, name: true } }, customer: { select: { name: true } } },
    }),
  ]);
  const map = new Map<string, WeekOwner>();
  const get = (o: { id: string; name: string }) => {
    let v = map.get(o.id);
    if (!v) { v = { ownerId: o.id, ownerName: o.name, visits: [], changes: [], overdue: [] }; map.set(o.id, v); }
    return v;
  };
  for (const v of visits) get(v.owner).visits.push({ date: v.date, customer: v.customer.name, kind: v.kind, summary: v.summary, decision: v.decision, followUp: v.followUp, due: v.due, done: v.done });
  for (const c of changes) get(c.opportunity.owner).changes.push({ at: c.createdAt, customer: c.opportunity.customer.name, product: c.opportunity.product.model, from: c.fromStage?.name ?? "（新建）", to: c.toStage.name, reason: c.reason });
  for (const o of overdue) get(o.owner).overdue.push({ customer: o.customer.name, followUp: o.followUp || o.summary, due: o.due! });
  const owners = [...map.values()].sort((a, b) => a.ownerName.localeCompare(b.ownerName, "zh-Hant"));
  return { week: w, owners };
}

/** 單一業務的 Markdown 段落（標題層級由 level 決定） */
export function ownerMarkdown(o: WeekOwner, level = 2): string {
  const h = "#".repeat(level);
  const L: string[] = [`${h} ${o.ownerName}`, ""];
  L.push(`${h}# 本週拜訪／聯繫（${o.visits.length}）`);
  if (!o.visits.length) L.push("- （無）");
  for (const v of o.visits) {
    L.push(`- ${formatDate(v.date)}｜${v.customer}｜${VISIT_KIND_LABEL[v.kind] ?? v.kind}：${v.summary}`);
    if (v.decision) L.push(`  - 決議：${v.decision}`);
    if (v.followUp) L.push(`  - 待辦：${v.followUp}${v.due ? `（到期 ${formatDate(v.due)}）` : ""}${v.done ? " ✔" : ""}`);
  }
  L.push("", `${h}# 商機階段異動（${o.changes.length}）`);
  if (!o.changes.length) L.push("- （無）");
  for (const c of o.changes) L.push(`- ${formatDate(c.at)}｜${c.customer}｜${c.product}：${c.from} → ${c.to}${c.reason ? `（原因：${c.reason}）` : ""}`);
  L.push("", `${h}# 逾期待辦（${o.overdue.length}）`);
  if (!o.overdue.length) L.push("- （無）");
  for (const d of o.overdue) L.push(`- ${d.customer}：${d.followUp}（到期 ${formatDate(d.due)}）`);
  L.push("");
  return L.join("\n");
}

export function buildDrafts(label: string, owners: WeekOwner[]) {
  const head = `# 業務週報（${label}）\n\n`;
  const drafts = owners.map((o) => ({ key: o.ownerId, name: o.ownerName, text: `${head}${ownerMarkdown(o, 2)}` }));
  if (owners.length > 1) drafts.unshift({ key: "ALL", name: "全部（依業務分組）", text: head + owners.map((o) => ownerMarkdown(o, 2)).join("\n") });
  return drafts;
}
