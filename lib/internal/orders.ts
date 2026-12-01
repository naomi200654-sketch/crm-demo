import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { PermissionError, type SessionUser } from "@/lib/scope";

/** 審核範圍：ADMIN/MANAGER 全部；REP 只有自己負責（Distributor.ownerId）的代理商 */
export function orderScope(s: SessionUser): Prisma.DistributorOrderWhereInput {
  if (s.role === "ADMIN" || s.role === "MANAGER") return {};
  if (s.role === "REP") return { distributor: { ownerId: s.userId } };
  return { id: "__none__" };
}

export function listOrdersForReview(s: SessionUser) {
  return prisma.distributorOrder.findMany({
    where: orderScope(s), orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 200,
    select: {
      id: true, number: true, status: true, orderDate: true, total: true, rejectReason: true, internalNote: true, reviewedAt: true,
      distributor: { select: { name: true, code: true, owner: { select: { name: true } } } },
      customer: { select: { name: true, nameZh: true } }, submittedBy: { select: { name: true } }, reviewedBy: { select: { name: true } },
      lines: { select: { id: true, qty: true, unitPrice: true, lineTotal: true, priceSource: true, priceBookVersion: true, spoId: true, product: { select: { model: true, floorPrice: true } } } },
    },
  });
}

const find = async (s: SessionUser, id: string) => {
  const o = await prisma.distributorOrder.findFirst({ where: { AND: [{ id: z.string().min(1).max(40).parse(id) }, orderScope(s)] }, select: { id: true, number: true, status: true, distributorId: true, lines: { select: { spoId: true, qty: true } } } });
  if (!o) throw new PermissionError("找不到此訂單或您沒有權限");
  return o;
};

/** 釋放此訂單預佔的 SPO 額度（駁回/取消） */
async function release(tx: Prisma.TransactionClient, lines: { spoId: string | null; qty: number }[]) {
  for (const l of lines) if (l.spoId) await tx.specialPrice.updateMany({ where: { id: l.spoId, usedQty: { gte: l.qty } }, data: { usedQty: { decrement: l.qty } } });
}

export async function confirmOrder(s: SessionUser, id: string) {
  const o = await find(s, id);
  const r = await prisma.distributorOrder.updateMany({ where: { id: o.id, status: "PENDING" }, data: { status: "CONFIRMED", reviewedById: s.userId, reviewedAt: new Date() } });
  if (r.count === 0) throw new Error("此訂單已處理過");
  await logAudit(s.userId, "APPROVE", "DistributorOrder", o.id, { number: o.number }, o.distributorId);
}
export async function rejectOrder(s: SessionUser, id: string, reason: string) {
  const why = z.string({ error: "請填寫駁回原因" }).trim().min(1, "請填寫駁回原因").max(300).parse(reason);
  const o = await find(s, id);
  await prisma.$transaction(async (tx) => {
    const r = await tx.distributorOrder.updateMany({ where: { id: o.id, status: "PENDING" }, data: { status: "REJECTED", rejectReason: why, reviewedById: s.userId, reviewedAt: new Date() } });
    if (r.count === 0) throw new Error("此訂單已處理過");
    await release(tx, o.lines);
  });
  await logAudit(s.userId, "REJECT", "DistributorOrder", o.id, { number: o.number, reason: why }, o.distributorId);
}
/** 已確認 → 已出貨；待審/已確認 → 取消（釋放特價額度） */
export async function setOrderStatus(s: SessionUser, id: string, to: "SHIPPED" | "CANCELLED") {
  const o = await find(s, id);
  await prisma.$transaction(async (tx) => {
    const from = to === "SHIPPED" ? ["CONFIRMED"] : ["PENDING", "CONFIRMED"];
    const r = await tx.distributorOrder.updateMany({ where: { id: o.id, status: { in: from } }, data: { status: to, reviewedById: s.userId, reviewedAt: new Date() } });
    if (r.count === 0) throw new Error("目前狀態不能執行此操作");
    if (to === "CANCELLED") await release(tx, o.lines);
  });
  await logAudit(s.userId, "UPDATE", "DistributorOrder", o.id, { number: o.number, status: to }, o.distributorId);
}
