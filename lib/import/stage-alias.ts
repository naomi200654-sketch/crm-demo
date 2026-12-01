/**
 * 代理商 DTS 狀態 → CRM 階段對照（冪等，會同步既有對照）。
 * DW（Design-Win）階段名稱即「DW」（2026-11-19 處長確認，不用中文譯名），為 DI 與 PR 之間的獨立階段。
 */
import type { Db } from "./common";
import { normStageToken } from "./dts";
export const DESIGN_WIN_STAGE = "DW";
/** 舊名稱（2026-11-19 曾用），會自動改名為 DW */
export const LEGACY_DESIGN_WIN_NAMES = ["設計勝出／定案"];
export const DESIGN_WIN_PROBABILITY = 70;
/** 2026-11-19 處長要求：有 DTS 代碼的階段一律只顯示代碼（舊名 → 代碼），會自動改名 */
export const STAGE_CODE_RENAMES: Record<string, string> = { "Lead": "NBO", "需求評估": "Pending", "送樣": "EVB", "Design-in": "DI", "試產": "PR", "量產": "MP", "失敗": "Fail" };
export async function ensureStageCodeNames(db: Db): Promise<number> {
  let n = 0;
  for (const [oldName, code] of Object.entries(STAGE_CODE_RENAMES)) {
    const ex = await db.pipelineStage.findFirst({ where: { name: oldName }, select: { id: true } });
    if (!ex) continue;
    if (await db.pipelineStage.findFirst({ where: { name: code }, select: { id: true } })) continue;
    await db.pipelineStage.update({ where: { id: ex.id }, data: { name: code } }); n++;
  }
  return n;
}

/** 確保「DW」階段存在：插在 DI 之後（其後階段 sortOrder +1），冪等 */
export async function ensureDesignWinStage(db: Db): Promise<{ created: boolean; id: string | null }> {
  await ensureStageCodeNames(db);
  const ex = await db.pipelineStage.findFirst({ where: { name: DESIGN_WIN_STAGE }, select: { id: true } });
  if (ex) return { created: false, id: ex.id };
  const legacy = await db.pipelineStage.findFirst({ where: { name: { in: LEGACY_DESIGN_WIN_NAMES } }, select: { id: true } });
  if (legacy) { await db.pipelineStage.update({ where: { id: legacy.id }, data: { name: DESIGN_WIN_STAGE } }); return { created: false, id: legacy.id }; }
  const di = await db.pipelineStage.findFirst({ where: { name: "DI" }, select: { sortOrder: true } });
  if (!di) return { created: false, id: null };
  const after = await db.pipelineStage.findMany({ where: { sortOrder: { gt: di.sortOrder } }, orderBy: { sortOrder: "desc" }, select: { id: true, sortOrder: true } });
  for (const st of after) await db.pipelineStage.update({ where: { id: st.id }, data: { sortOrder: st.sortOrder + 1 } });
  const st = await db.pipelineStage.create({ data: { name: DESIGN_WIN_STAGE, probability: DESIGN_WIN_PROBABILITY, sortOrder: di.sortOrder + 1, color: "#c084fc", isWon: false, isLost: false } });
  return { created: true, id: st.id };
}

export const DEFAULT_STAGE_ALIASES: { alias: string; stage: string; label: string; note?: string }[] = [
  { alias: "NBO", stage: "NBO", label: "NBO" },
  { alias: "PENDING", stage: "Pending", label: "Pending" },
  { alias: "DI", stage: "DI", label: "DI" },
  { alias: "DW", stage: DESIGN_WIN_STAGE, label: "DW", note: "2026-11-19 處長確認：階段名稱一律用 DW" },
  { alias: "MP", stage: "MP", label: "MP" },
];
export async function ensureStageAliases(db: Db): Promise<{ created: number; updated: number; skipped: number; missingStages: string[]; movedOpportunities: number }> {
  await ensureDesignWinStage(db);
  const stages = await db.pipelineStage.findMany({ select: { id: true, name: true } });
  const out = { created: 0, updated: 0, skipped: 0, missingStages: [] as string[], movedOpportunities: 0 };
  for (const a of DEFAULT_STAGE_ALIASES) {
    const st = stages.find((s) => s.name === a.stage);
    if (!st) { out.missingStages.push(a.stage); continue; }
    const ex = await db.stageAlias.findUnique({ where: { alias: a.alias } });
    if (ex) {
      if (ex.stageId === st.id && ex.label === a.label && (ex.note ?? null) === (a.note ?? null)) { out.skipped++; continue; }
      await db.stageAlias.update({ where: { id: ex.id }, data: { stageId: st.id, label: a.label, note: a.note ?? null } });
      // 由 DTS 匯入、原文狀態為此別名且仍停在舊對照階段的商機，一併移到新階段（保留異動紀錄）
      if (ex.stageId !== st.id) {
        const opps = await db.opportunity.findMany({ where: { stageId: ex.stageId, source: "IMPORT", sourceRef: { startsWith: "dts:" } }, select: { id: true, dtsStatusRaw: true } });
        const actor = await db.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
        for (const o of opps.filter((o) => normStageToken(o.dtsStatusRaw ?? "") === a.alias)) {
          await db.opportunity.update({ where: { id: o.id }, data: { stageId: st.id } });
          if (actor) await db.stageChange.create({ data: { opportunityId: o.id, fromStageId: ex.stageId, toStageId: st.id, userId: actor.id, reason: `DTS 狀態對照更新：${a.label}` } });
          out.movedOpportunities++;
        }
      }
      out.updated++;
      continue;
    }
    await db.stageAlias.create({ data: { alias: a.alias, stageId: st.id, label: a.label, note: a.note ?? null } });
    out.created++;
  }
  return out;
}
