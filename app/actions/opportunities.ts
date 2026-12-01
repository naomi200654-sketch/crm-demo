"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { assertCanDelete, assertCanTransfer, PermissionError, scope, type SessionUser } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { fail, parseForm, zId, zInt, zMonth, zNum, zOpt } from "@/lib/form";
import type { ActionResult } from "@/components/ui";
import { emit } from "@/lib/hooks/events";
import { STALE_REASON, isStale } from "@/lib/dts-rules";
import { roundUnitPrice } from "@/lib/format";
import { pendingCutoffSortOrder } from "@/lib/stages-lookup";
import { seesAll } from "@/lib/scope";

const NOT_FOUND = "找不到商機或無權存取";

async function loadOpp(s: SessionUser, id: string) {
  const o = await prisma.opportunity.findFirst({
    where: { AND: [{ id }, scope.opportunity(s)] },
    include: { stage: true },
  });
  if (!o) throw new PermissionError(NOT_FOUND);
  return o;
}

/** 負責業務：業務一律自己；主管/管理者可選內部使用者 */
async function resolveOwner(s: SessionUser, requested: string | null | undefined, fallback: string) {
  if (s.role === "REP") return s.userId;
  const id = requested || fallback;
  const u = await prisma.user.findFirst({ where: { AND: [{ id }, scope.user(s)] }, select: { id: true } });
  if (!u) throw new Error("負責業務不正確");
  return u.id;
}

const base = z.object({
  customerId: zId("客戶"),
  productId: zId("產品型號"),
  application: zOpt("應用", 80),
  qty: zInt("預估總量", 0, 1_000_000_000),
  price: zNum("單價", 0, 100000),
  closeMonth: zMonth,
  nextStep: zOpt("下一步", 300),
  competitor: zOpt("競品", 80),
  latestProgress: zOpt("最新進度", 500),
});
const createSchema = base.extend({
  stageId: zId("階段"),
  ownerId: zOpt("負責業務", 40),
  lostReason: zOpt("失敗原因", 300),
});

export async function createOpportunity(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const v = parseForm(createSchema, fd);
    const [customer, product, stage] = await Promise.all([
      prisma.customer.findFirst({ where: { AND: [{ id: v.customerId }, scope.customer(s)] }, select: { id: true, ownerId: true } }),
      prisma.product.findUnique({ where: { id: v.productId }, select: { id: true } }),
      prisma.pipelineStage.findUnique({ where: { id: v.stageId } }),
    ]);
    if (!customer) throw new Error("找不到客戶或無權存取");
    if (!product) throw new Error("產品型號不正確");
    if (!stage) throw new Error("階段不正確");
    if (stage.isLost && !v.lostReason) throw new Error("失敗階段必須填寫失敗原因");
    const ownerId = await resolveOwner(s, v.ownerId, customer.ownerId);
    const o = await prisma.$transaction(async (tx) => {
      const o = await tx.opportunity.create({
        data: {
          customerId: v.customerId, productId: v.productId, application: v.application, stageId: v.stageId, qty: v.qty, price: roundUnitPrice(v.price),
          closeMonth: v.closeMonth, ownerId, nextStep: v.nextStep, competitor: v.competitor, lostReason: stage.isLost ? v.lostReason : null,
          latestProgress: v.latestProgress, lastUpdatedAt: new Date(),
        },
      });
      await tx.stageChange.create({ data: { opportunityId: o.id, fromStageId: null, toStageId: v.stageId, userId: s.userId, reason: "建立商機" } });
      return o;
    });
    await logAudit(s.userId, "CREATE", "Opportunity", o.id, { stage: stage.name, qty: v.qty, price: v.price });
    revalidatePath("/opportunities");
    return { ok: true, message: o.id };
  } catch (e) {
    return fail(e);
  }
}

export async function updateOpportunity(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const o = await loadOpp(s, id);
    const v = parseForm(base.extend({ lostReason: zOpt("失敗原因", 300) }), fd);
    if (o.stage.isLost && !v.lostReason) throw new Error("失敗商機必須保留失敗原因");
    if (v.customerId !== o.customerId) {
      const c = await prisma.customer.findFirst({ where: { AND: [{ id: v.customerId }, scope.customer(s)] }, select: { id: true } });
      if (!c) throw new Error("找不到客戶或無權存取");
    }
    const p = await prisma.product.findUnique({ where: { id: v.productId }, select: { id: true } });
    if (!p) throw new Error("產品型號不正確");
    await prisma.opportunity.update({
      where: { id },
      data: {
        customerId: v.customerId, productId: v.productId, application: v.application, qty: v.qty, price: roundUnitPrice(v.price), closeMonth: v.closeMonth,
        nextStep: v.nextStep, competitor: v.competitor, ...(o.stage.isLost ? { lostReason: v.lostReason } : {}),
        ...(fd.has("latestProgress") ? { latestProgress: v.latestProgress } : {}), lastUpdatedAt: new Date(),
      },
    });
    await logAudit(s.userId, "UPDATE", "Opportunity", id, {
      before: { qty: o.qty, price: o.price, closeMonth: o.closeMonth, productId: o.productId },
      after: { qty: v.qty, price: v.price, closeMonth: v.closeMonth, productId: v.productId },
    });
    revalidatePath("/opportunities");
    revalidatePath(`/opportunities/${id}`);
    revalidatePath("/forecast");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 變更階段：記錄 StageChange（from/to/操作者/原因）；失敗階段原因必填；離開失敗階段清除失敗原因 */
export async function moveOpportunity(id: string, stageId: string, reason?: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const o = await loadOpp(s, id);
    const whyRaw = String(reason ?? "").trim().slice(0, 300);
    const to = await prisma.pipelineStage.findUnique({ where: { id: String(stageId) } });
    if (!to) throw new Error("階段不正確");
    if (to.id === o.stageId) throw new Error("商機已在此階段");
    if (to.isLost && !whyRaw) throw new Error("改為「Fail」時必須填寫原因");
    const why = whyRaw || "看板拖曳調整階段";
    await prisma.$transaction(async (tx) => {
      await tx.opportunity.update({ where: { id }, data: { stageId: to.id, lostReason: to.isLost ? why : null, lastUpdatedAt: new Date() } });
      await tx.stageChange.create({ data: { opportunityId: id, fromStageId: o.stageId, toStageId: to.id, userId: s.userId, reason: why } });
    });
    await logAudit(s.userId, "STAGE_CHANGE", "Opportunity", id, { from: o.stage.name, to: to.name, reason: why });
    await emit({ type: "stageChanged", opportunityId: id, fromStageId: o.stageId, toStageId: to.id, userId: s.userId, reason: why });
    revalidatePath("/opportunities");
    revalidatePath(`/opportunities/${id}`);
    revalidatePath("/forecast");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function transferOpportunity(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanTransfer(s);
    const o = await loadOpp(s, id);
    const { ownerId } = parseForm(z.object({ ownerId: zId("負責業務") }), fd);
    const nid = await resolveOwner(s, ownerId, o.ownerId);
    if (nid === o.ownerId) throw new Error("負責業務未變更");
    await prisma.opportunity.update({ where: { id }, data: { ownerId: nid } });
    await logAudit(s.userId, "TRANSFER", "Opportunity", id, { from: o.ownerId, to: nid });
    revalidatePath("/opportunities");
    revalidatePath(`/opportunities/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteOpportunity(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanDelete(s);
    const o = await loadOpp(s, id);
    const n = await prisma.quoteOrder.count({ where: { opportunityId: id } });
    if (n > 0) throw new Error(`此商機已有 ${n} 筆報價/訂單，不可刪除`);
    await prisma.opportunity.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "Opportunity", id, { customerId: o.customerId, stage: o.stage.name });
    revalidatePath("/opportunities");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}


/**
 * 「Pending」或更早階段且超過 90 天未更新的商機 → 批次轉「Fail」（原因「90 天未更新自動結案」）。
 * 只由主管／管理者手動觸發（不在背景自動改資料）；伺服器端重新判斷，不信任 client 清單。
 */
export async function closeStaleOpportunities(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    if (!seesAll(s)) throw new PermissionError("只有主管或管理者可以批次結案");
    if (fd.get("confirm") !== "yes") throw new Error("請勾選確認");
    const stages = await prisma.pipelineStage.findMany({ orderBy: { sortOrder: "asc" } });
    const lost = stages.find((x) => x.isLost);
    const cutoff = await pendingCutoffSortOrder(prisma);
    if (!lost) throw new Error("找不到「Fail」階段");
    if (cutoff == null) throw new Error("找不到「Pending」階段，無法判斷建議結案範圍（不會以 sortOrder=2 猜測）");
    const cands = await prisma.opportunity.findMany({ where: { AND: [scope.opportunity(s), { stage: { isLost: false, isWon: false, sortOrder: { lte: cutoff } } }] }, select: { id: true, stageId: true, lastUpdatedAt: true, updatedAt: true, stage: { select: { sortOrder: true, isWon: true, isLost: true } } } });
    const stale = cands.filter((o) => isStale(o, cutoff));
    if (!stale.length) return { ok: true, message: "沒有需要結案的商機" };
    await prisma.$transaction(async (tx) => {
      for (const o of stale) {
        await tx.opportunity.update({ where: { id: o.id }, data: { stageId: lost.id, lostReason: STALE_REASON, lastUpdatedAt: new Date() } });
        await tx.stageChange.create({ data: { opportunityId: o.id, fromStageId: o.stageId, toStageId: lost.id, userId: s.userId, reason: STALE_REASON } });
      }
    });
    await logAudit(s.userId, "STAGE_CHANGE", "Opportunity", "batch", { action: "staleClose", count: stale.length, ids: stale.map((o) => o.id).slice(0, 200) });
    await emit({ type: "opportunitiesAutoClosed", ids: stale.map((o) => o.id), userId: s.userId });
    revalidatePath("/opportunities"); revalidatePath("/dashboard"); revalidatePath("/forecast");
    return { ok: true, message: `已將 ${stale.length} 筆商機轉為 Fail（${STALE_REASON}）` };
  } catch (e) {
    return fail(e);
  }
}


const MAX_BATCH = 100;

function parseIds(raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,]+/) : [];
  const ids = [...new Set(arr.map((x) => String(x).trim()).filter((x) => x && x.length <= 40))];
  if (!ids.length) throw new Error("請先勾選商機");
  if (ids.length > MAX_BATCH) throw new Error(`一次最多 ${MAX_BATCH} 筆`);
  return ids;
}

export async function batchMoveOpportunities(input: { ids: string[]; stageId: string; reason?: string }): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const ids = parseIds(input.ids);
    const to = await prisma.pipelineStage.findUnique({ where: { id: String(input.stageId) } });
    if (!to) throw new Error("階段不正確");
    const whyRaw = String(input.reason ?? "").trim().slice(0, 300);
    if (to.isLost && !whyRaw) throw new Error("改為「Fail」時必須填寫原因");
    const why = whyRaw || "批次調整階段";
    const rows = await prisma.opportunity.findMany({ where: { AND: [{ id: { in: ids } }, scope.opportunity(s)] }, include: { stage: true } });
    if (rows.length !== ids.length) throw new Error("部分商機不存在或無權存取");
    const moved: typeof rows = [];
    await prisma.$transaction(async (tx) => {
      for (const o of rows) {
        if (o.stageId === to.id) continue;
        await tx.opportunity.update({ where: { id: o.id }, data: { stageId: to.id, lostReason: to.isLost ? why : null, lastUpdatedAt: new Date() } });
        await tx.stageChange.create({ data: { opportunityId: o.id, fromStageId: o.stageId, toStageId: to.id, userId: s.userId, reason: why } });
        moved.push(o);
      }
    }, { timeout: 20_000 });
    for (const o of moved) await emit({ type: "stageChanged", opportunityId: o.id, fromStageId: o.stageId, toStageId: to.id, userId: s.userId, reason: why });
    await logAudit(s.userId, "STAGE_CHANGE", "Opportunity", "batch", { to: to.name, reason: why, count: moved.length, ids: ids.slice(0, 200) });
    revalidatePath("/opportunities");
    revalidatePath("/forecast");
    return { ok: true, message: `已將 ${moved.length} 筆商機改為 ${to.name}` };
  } catch (e) {
    return fail(e);
  }
}

export async function batchTransferOpportunities(input: { ids: string[]; ownerId: string }): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanTransfer(s);
    const ids = parseIds(input.ids);
    const nid = await resolveOwner(s, input.ownerId, s.userId);
    const rows = await prisma.opportunity.findMany({ where: { AND: [{ id: { in: ids } }, scope.opportunity(s)] }, select: { id: true, ownerId: true } });
    if (rows.length !== ids.length) throw new Error("部分商機不存在或無權存取");
    const changed = rows.filter((o) => o.ownerId !== nid);
    await prisma.$transaction(async (tx) => {
      for (const o of changed) {
        await tx.opportunity.update({ where: { id: o.id }, data: { ownerId: nid, lastUpdatedAt: new Date() } });
      }
    });
    await logAudit(s.userId, "TRANSFER", "Opportunity", "batch", { to: nid, count: changed.length, ids: changed.map((o) => o.id).slice(0, 200) });
    revalidatePath("/opportunities");
    return { ok: true, message: `已將 ${changed.length} 筆商機改為指定負責業務` };
  } catch (e) {
    return fail(e);
  }
}

export async function createOpportunitiesBatch(rows: {
  customerId: string; productId: string; qty: number; price?: number; stageId?: string; closeMonth?: string; application?: string; ownerId?: string;
}[]): Promise<ActionResult> {
  try {
    const s = await requireSession();
    if (!Array.isArray(rows) || !rows.length) throw new Error("沒有可建立的列");
    if (rows.length > MAX_BATCH) throw new Error(`一次最多 ${MAX_BATCH} 筆`);
    const defaultStage = await prisma.pipelineStage.findFirst({ where: { name: "NBO" }, select: { id: true, isLost: true, name: true } });
    if (!defaultStage) throw new Error("找不到預設階段 NBO");
    const ids: string[] = [];
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < rows.length; i++) {
        const raw = rows[i]!;
        const v = createSchema.safeParse({
          customerId: raw.customerId,
          productId: raw.productId,
          application: raw.application ?? "",
          qty: raw.qty,
          price: (() => { const n = Number(raw.price ?? 0); if (!Number.isFinite(n)) throw new Error(`第 ${i + 1} 列：單價須為數字`); return n; })(),
          closeMonth: raw.closeMonth || new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7),
          stageId: raw.stageId || defaultStage.id,
          ownerId: raw.ownerId ?? "",
          lostReason: "",
        });
        if (!v.success) throw new Error(`第 ${i + 1} 列：${v.error.issues[0]?.message ?? "資料不正確"}`);
        const [customer, product, stage] = await Promise.all([
          tx.customer.findFirst({ where: { AND: [{ id: v.data.customerId }, scope.customer(s)] }, select: { id: true, ownerId: true } }),
          tx.product.findUnique({ where: { id: v.data.productId }, select: { id: true } }),
          tx.pipelineStage.findUnique({ where: { id: v.data.stageId } }),
        ]);
        if (!customer) throw new Error(`第 ${i + 1} 列：找不到客戶或無權存取`);
        if (!product) throw new Error(`第 ${i + 1} 列：產品型號不正確`);
        if (!stage) throw new Error(`第 ${i + 1} 列：階段不正確`);
        if (stage.isLost) throw new Error(`第 ${i + 1} 列：批次新增不可直接設為 Fail，請建立後再變更階段`);
        const ownerId = await resolveOwner(s, v.data.ownerId, customer.ownerId);
        const o = await tx.opportunity.create({
          data: {
            customerId: v.data.customerId, productId: v.data.productId, application: v.data.application, stageId: v.data.stageId,
            qty: v.data.qty, price: roundUnitPrice(v.data.price), closeMonth: v.data.closeMonth, ownerId,
            lastUpdatedAt: new Date(),
          },
        });
        await tx.stageChange.create({ data: { opportunityId: o.id, fromStageId: null, toStageId: v.data.stageId, userId: s.userId, reason: "批次建立商機" } });
        ids.push(o.id);
      }
    }, { timeout: 20_000 });
    await logAudit(s.userId, "CREATE", "Opportunity", "batch", { count: ids.length, ids: ids.slice(0, 200) });
    revalidatePath("/opportunities");
    return { ok: true, message: `已新增 ${ids.length} 筆商機` };
  } catch (e) {
    return fail(e);
  }
}
