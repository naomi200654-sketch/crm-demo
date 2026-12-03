import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { PermissionError, type SessionUser } from "@/lib/scope";
import { formatCurrency } from "@/lib/format";
import { notifyUsers, partnerBase } from "@/lib/notify";
import { setLineQuoteNo } from "@/lib/erp-quotes/service";

/** 審核範圍：ADMIN/MANAGER 全部；REP 只有自己負責（Distributor.ownerId）的代理商 */
export function orderScope(s: SessionUser): Prisma.DistributorOrderWhereInput {
  if (s.role === "ADMIN" || s.role === "MANAGER") return {};
  if (s.role === "REP") return { distributor: { ownerId: s.userId } };
  return { id: "__none__" };
}

export function listOrdersForReview(s: SessionUser, f: { status?: string; distributorId?: string } = {}) {
  return prisma.distributorOrder.findMany({
    where: { AND: [orderScope(s), f.status ? { status: f.status } : {}, f.distributorId ? { distributorId: f.distributorId } : {}] }, orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 200,
    select: {
      id: true, number: true, status: true, orderDate: true, total: true, rejectReason: true, rejectStage: true, internalNote: true, reviewedAt: true, distApprovedAt: true, distributorId: true,
      distributor: { select: { name: true, code: true, erpCustomerCode: true, owner: { select: { name: true } } } },
      customer: { select: { name: true, nameZh: true } }, submittedBy: { select: { name: true } }, reviewedBy: { select: { name: true } }, distApprovedBy: { select: { name: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { id: true, lineNo: true, subNumber: true, qty: true, unitPrice: true, lineTotal: true, priceSource: true, priceBookVersion: true, spoId: true, quoteNo: true, quoteMatch: true, productId: true, customerId: true, customer: { select: { name: true, nameZh: true } }, product: { select: { model: true, floorPrice: true } } } },
    },
  });
}

/** 審核頁「修改報價單號」下拉選單：依料號列出有效（未停用、未過期）的報價 */
export async function quoteOptionsForLines(productIds: string[], distributorIds: string[]) {
  if (!productIds.length) return [];
  const today = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date())}T00:00:00+08:00`);
  return prisma.erpQuote.findMany({
    where: { isActive: true, productId: { in: [...new Set(productIds)] }, expiryDate: { gte: today }, OR: [{ distributorId: { in: [...new Set(distributorIds)] } }, { distributorId: null, distributorCode: null }] },
    orderBy: [{ kind: "desc" }, { createdDate: "desc" }, { quoteNo: "desc" }], take: 5000,
    select: { id: true, quoteNo: true, kind: true, productId: true, distributorId: true, distributorCode: true, customerId: true, customerNameRaw: true, unitPrice: true, expiryDate: true },
  });
}

const find = async (s: SessionUser, id: string) => {
  const o = await prisma.distributorOrder.findFirst({ where: { AND: [{ id: z.string().min(1).max(40).parse(id) }, orderScope(s)] }, select: { id: true, number: true, status: true, distributorId: true, submittedById: true, distApprovedById: true, total: true, lines: { select: { spoId: true, qty: true } } } });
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
  const base = await partnerBase(o.distributorId);
  await notifyUsers([o.submittedById, o.distApprovedById], { kind: "ORDER_CONFIRMED", title: `訂單 ${o.number} 已由原廠確認`, body: `合計 ${formatCurrency(o.total)}。`, link: base ? `${base}/orders/${o.id}` : null });
}
export async function rejectOrder(s: SessionUser, id: string, reason: string) {
  const why = z.string({ error: "請填寫駁回原因" }).trim().min(1, "請填寫駁回原因").max(300).parse(reason);
  const o = await find(s, id);
  await prisma.$transaction(async (tx) => {
    const r = await tx.distributorOrder.updateMany({ where: { id: o.id, status: "PENDING" }, data: { status: "REJECTED", rejectStage: "原廠", rejectReason: why, reviewedById: s.userId, reviewedAt: new Date() } });
    if (r.count === 0) throw new Error("此訂單已處理過");
    await release(tx, o.lines);
  });
  await logAudit(s.userId, "REJECT", "DistributorOrder", o.id, { number: o.number, reason: why }, o.distributorId);
  const base = await partnerBase(o.distributorId);
  await notifyUsers([o.submittedById, o.distApprovedById], { kind: "ORDER_REJECTED", title: `訂單 ${o.number} 被原廠駁回`, body: `理由：${why}`, link: base ? `${base}/orders/${o.id}` : null });
}

/** 內部審核：修改某行的 ERP 報價單號（只能改自己範圍內、尚未出貨／取消的訂單） */
export async function updateLineQuoteNo(s: SessionUser, orderId: string, lineId: string, quoteNo: string) {
  const o = await find(s, orderId);
  if (!["DIST_REVIEW", "PENDING", "CONFIRMED"].includes(o.status)) throw new Error("此訂單狀態不能再修改報價單號");
  const no = z.string().trim().max(40, "報價單號最多 40 字").parse(quoteNo ?? "");
  const line = await prisma.distributorOrderLine.findFirst({ where: { id: String(lineId).slice(0, 40), orderId: o.id }, select: { id: true } });
  if (!line) throw new PermissionError("找不到此明細");
  await setLineQuoteNo(s.userId, line.id, no, o.distributorId);
}
/** 已確認 → 已出貨；待審/已確認 → 取消（釋放特價額度） */
export async function setOrderStatus(s: SessionUser, id: string, to: "SHIPPED" | "CANCELLED") {
  const o = await find(s, id);
  await prisma.$transaction(async (tx) => {
    const from = to === "SHIPPED" ? ["CONFIRMED"] : ["DIST_REVIEW", "PENDING", "CONFIRMED"];
    const r = await tx.distributorOrder.updateMany({ where: { id: o.id, status: { in: from } }, data: { status: to, reviewedById: s.userId, reviewedAt: new Date() } });
    if (r.count === 0) throw new Error("目前狀態不能執行此操作");
    if (to === "CANCELLED") await release(tx, o.lines);
  });
  await logAudit(s.userId, "UPDATE", "DistributorOrder", o.id, { number: o.number, status: to }, o.distributorId);
}

/** ERP 匯出：一行明細一列（子單號可直接拆單）。只匯出範圍內的訂單 */
export async function ordersForErpExport(s: SessionUser, opts: { status?: string[]; ids?: string[] }) {
  const where: Prisma.DistributorOrderWhereInput = { AND: [orderScope(s), opts.ids?.length ? { id: { in: opts.ids } } : {}, opts.status?.length ? { status: { in: opts.status } } : {}] };
  return prisma.distributorOrder.findMany({
    where, orderBy: { orderDate: "asc" }, take: 2000,
    select: {
      id: true, number: true, status: true, orderDate: true, reviewedAt: true,
      distributor: { select: { name: true, code: true, erpCustomerCode: true } }, customer: { select: { name: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { lineNo: true, subNumber: true, qty: true, unitPrice: true, priceSource: true, quoteNo: true, quoteMatch: true, customer: { select: { name: true, nameZh: true } }, product: { select: { model: true } } } },
    },
  });
}

/** 內部列印 */
export function getOrderForPrint(s: SessionUser, id: string) {
  return prisma.distributorOrder.findFirst({
    where: { AND: [{ id: String(id).slice(0, 40) }, orderScope(s)] },
    select: {
      id: true, number: true, status: true, orderDate: true, total: true, distApprovedAt: true, reviewedAt: true,
      distributor: { select: { name: true } }, customer: { select: { name: true, nameZh: true } },
      submittedBy: { select: { name: true } }, distApprovedBy: { select: { name: true } }, reviewedBy: { select: { name: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { id: true, lineNo: true, subNumber: true, qty: true, unitPrice: true, quoteNo: true, customer: { select: { name: true, nameZh: true } }, product: { select: { model: true, description: true } } } },
    },
  });
}

/** 審核頁「代理商」篩選下拉：只列出權限內有訂單的代理商 */
export async function reviewDistributorOptions(s: SessionUser) {
  const g = await prisma.distributorOrder.groupBy({ by: ["distributorId"], where: orderScope(s) });
  const ds = await prisma.distributor.findMany({ where: { id: { in: g.map((x) => x.distributorId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return ds;
}
