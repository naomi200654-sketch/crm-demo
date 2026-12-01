import { prisma } from "@/lib/prisma";

/** 稽核告警：大量匯出（> 1000 列）、非工作時間（Asia/Taipei 週一至五 08:00–20:00 以外，含週末）的操作 */
export const BULK_EXPORT_ROWS = 1000;
export type AlertKind = "BULK_EXPORT" | "OFF_HOURS";
export const ALERT_LABEL: Record<AlertKind, string> = { BULK_EXPORT: "大量匯出", OFF_HOURS: "非工作時間" };

const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", weekday: "short", hour: "2-digit", hourCycle: "h23" });

export function isOffHours(d: Date): boolean {
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour);
  return parts.weekday === "Sat" || parts.weekday === "Sun" || hour < 8 || hour >= 20;
}

export function alertKinds(log: { action: string; time: Date; detail: string | null }): AlertKind[] {
  const out: AlertKind[] = [];
  if (log.action === "EXPORT" && log.detail) {
    try {
      const rows = Number((JSON.parse(log.detail) as { rows?: unknown }).rows);
      if (Number.isFinite(rows) && rows > BULK_EXPORT_ROWS) out.push("BULK_EXPORT");
    } catch { /* detail 非 JSON 則略過 */ }
  }
  if (log.action !== "LOGOUT" && isOffHours(log.time)) out.push("OFF_HOURS");
  return out;
}

/** 近 N 天有告警的紀錄 id（SQLite 無法做時區運算，於程式內判斷；上限 20000 筆） */
export async function alertLogIds(days: number, now = new Date()): Promise<string[]> {
  const logs = await prisma.auditLog.findMany({
    where: { time: { gte: new Date(now.getTime() - days * 86400_000) } },
    select: { id: true, action: true, time: true, detail: true },
    orderBy: { time: "desc" }, take: 20000,
  });
  return logs.filter((l) => alertKinds(l).length > 0).map((l) => l.id);
}
