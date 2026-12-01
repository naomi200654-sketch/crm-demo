import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import type { PartnerCtx } from "@/lib/partner/tenant";

/** 產品目錄（共用資料）：只給 id/型號/系列，不含底價與 ASP */
export const listCatalog = () => prisma.product.findMany({ where: { isActive: true }, orderBy: { model: "asc" }, select: { id: true, model: true, family: true } });

export async function getOpening(ctx: PartnerCtx) {
  const rows = await prisma.inventoryOpening.findMany({
    where: { distributorId: ctx.distributorId }, orderBy: { product: { model: "asc" } },
    select: { qty: true, filledAt: true, product: { select: { id: true, model: true, family: true } } },
  });
  return { locked: rows.length > 0, filledAt: rows[0]?.filledAt ?? null, rows: rows.map((r) => ({ productId: r.product.id, model: r.product.model, family: r.product.family, qty: r.qty })) };
}

const qty = z.coerce.number({ error: "數量必須是數字" }).int("數量必須是整數").min(0, "數量不可為負").max(1_000_000_000, "數量過大");
const linesSchema = z.array(z.object({ productId: z.string().min(1).max(40), qty })).min(1, "請至少填寫一個產品型號").max(500);

/** 代理商只能首次填寫：已有資料即鎖定（伺服器端檢查，不看前端狀態） */
export async function submitOpening(ctx: PartnerCtx, raw: unknown) {
  const v = linesSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  const ids = v.data.map((l) => l.productId);
  if (new Set(ids).size !== ids.length) throw new Error("同一個產品型號不可重複填寫");
  const products = await prisma.product.count({ where: { id: { in: ids }, isActive: true } });
  if (products !== ids.length) throw new Error("包含不存在的產品型號");
  await prisma.$transaction(async (tx) => {
    if ((await tx.inventoryOpening.count({ where: { distributorId: ctx.distributorId } })) > 0) throw new Error("期初庫存已送出並鎖定；如需修改請提出申請");
    await tx.inventoryOpening.createMany({ data: v.data.map((l) => ({ distributorId: ctx.distributorId, productId: l.productId, qty: l.qty, filledById: ctx.userId })) });
  });
  await logAudit(ctx.userId, "CREATE", "InventoryOpening", ctx.distributorId, { lines: v.data.length }, ctx.distributorId);
}

const reqSchema = z.object({
  productId: z.string().min(1).max(40), newQty: qty,
  reason: z.string({ error: "請填寫修改原因" }).trim().min(2, "請填寫修改原因").max(300, "原因最多 300 字"),
});

export async function requestOpeningChange(ctx: PartnerCtx, raw: unknown) {
  const v = reqSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  if ((await prisma.inventoryOpening.count({ where: { distributorId: ctx.distributorId } })) === 0) throw new Error("尚未送出期初庫存，請直接填寫");
  const p = await prisma.product.findFirst({ where: { id: v.data.productId, isActive: true }, select: { id: true } });
  if (!p) throw new Error("產品型號不存在");
  const pending = await prisma.openingChangeRequest.findFirst({ where: { distributorId: ctx.distributorId, productId: p.id, status: "PENDING" }, select: { id: true } });
  if (pending) throw new Error("此型號已有待審的修改申請");
  const r = await prisma.openingChangeRequest.create({ data: { ...v.data, distributorId: ctx.distributorId, requestedById: ctx.userId }, select: { id: true } });
  await logAudit(ctx.userId, "CREATE", "OpeningChangeRequest", r.id, { productId: p.id, newQty: v.data.newQty }, ctx.distributorId);
}

export function listOpeningRequests(ctx: PartnerCtx) {
  return prisma.openingChangeRequest.findMany({
    where: { distributorId: ctx.distributorId }, orderBy: { createdAt: "desc" }, take: 50,
    select: { id: true, newQty: true, reason: true, status: true, createdAt: true, reviewedAt: true, product: { select: { model: true } } },
  });
}
