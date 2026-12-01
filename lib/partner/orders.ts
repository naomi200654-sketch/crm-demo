import { z } from "zod";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { currentBookFor, resolvePrice, PriceError } from "@/lib/pricing/resolve";
import type { PartnerCtx } from "@/lib/partner/tenant";
import { calcLineTotal, roundUnitPrice } from "@/lib/format";

/**
 * 代理商下單（規格「代理商不顯示金額」的明確例外）：
 * 只回傳「該代理商自己的進貨單價」（SPO 或 Price Book Disty Cost）。
 * 底價、<1Ku/1–10Ku/11–30Ku 終端參考價、其他代理商價格、SPO 編號/來源/額度、毛利、商機一律不回傳。
 */
const MAX_LINES = 50;

export const orderInputSchema = z.object({
  customerId: z.string().max(40).optional().transform((v) => v || null),
  note: z.string().trim().max(300, "備註最多 300 字").optional().transform((v) => v || null),
  // 未知欄位（unitPrice、distributorId、spoId、lineTotal…）會被 zod 丟棄
  lines: z.array(z.object({
    productId: z.string({ error: "請選擇料號" }).min(1, "請選擇料號").max(40),
    qty: z.coerce.number({ error: "數量必須是數字" }).int("數量必須是整數").min(1, "數量需大於 0").max(100_000_000, "數量過大"),
  })).min(1, "請至少填寫一行明細").max(MAX_LINES, `明細最多 ${MAX_LINES} 行`),
});
export type OrderInput = z.input<typeof orderInputSchema>;

/** 可下單的料號：當期 Price Book 有價且料號啟用。只回傳 id/型號/說明（不含任何價格） */
export async function listOrderableProducts(_ctx: PartnerCtx, date = new Date()) {
  const book = await currentBookFor(date);
  if (!book) return [];
  const rows = await prisma.priceBookEntry.findMany({
    where: { priceBookId: book.id, product: { isActive: true } },
    select: { product: { select: { id: true, model: true, description: true, package: true } } },
    orderBy: { product: { model: "asc" } },
  });
  return rows.map((r) => r.product);
}
/** 只列自家「已核准」客戶（由報備核准而來；自己代理商名下） */
export function listOrderCustomers(ctx: PartnerCtx) {
  return prisma.customer.findMany({ where: { distributorId: ctx.distributorId }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, nameZh: true } });
}

async function checkCustomer(ctx: PartnerCtx, customerId: string | null) {
  if (!customerId) return;
  const c = await prisma.customer.findFirst({ where: { id: customerId, distributorId: ctx.distributorId }, select: { id: true } });
  if (!c) throw new Error("找不到此終端客戶");
}

type Priced = { productId: string; model: string; qty: number; unitPrice: number; lineTotal: number; source: "SPO" | "PB"; spoId: string | null; priceBookVersion: string; tierLabel: string };

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
/** 逐行定價；同一 SPO 的多行會累計已預佔量 */
async function priceLines(ctx: PartnerCtx, input: z.output<typeof orderInputSchema>, db: Tx | typeof prisma, date: Date): Promise<Priced[]> {
  const ids = [...new Set(input.lines.map((l) => l.productId))];
  const prods = await db.product.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, model: true } });
  const pm = new Map(prods.map((p) => [p.id, p.model]));
  const extra: Record<string, number> = {};
  const out: Priced[] = [];
  for (const l of input.lines) {
    const model = pm.get(l.productId);
    if (!model) throw new Error("料號不存在或已停用");
    let r;
    try { r = await resolvePrice({ distributorId: ctx.distributorId, productId: l.productId, qty: l.qty, date, customerId: input.customerId }, db, extra); }
    catch (e) { if (e instanceof PriceError) throw new Error(`${model}：${e.message}`); throw e; }
    if (r.spoId) extra[r.spoId] = (extra[r.spoId] ?? 0) + l.qty;
    out.push({ productId: l.productId, model, qty: l.qty, unitPrice: roundUnitPrice(r.unitPrice), lineTotal: calcLineTotal(r.unitPrice, l.qty), source: r.source, spoId: r.spoId ?? null, priceBookVersion: r.priceBookVersion, tierLabel: r.tierLabel });
  }
  return out;
}

/** 即時試算（唯讀）。回傳只有 { productId, qty, unitPrice, lineTotal } 與合計 */
export async function quoteOrder(ctx: PartnerCtx, raw: unknown) {
  const v = orderInputSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  await checkCustomer(ctx, v.data.customerId);
  const lines = await priceLines(ctx, v.data, prisma, new Date());
  return { lines: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice, lineTotal: l.lineTotal })), total: Math.round(lines.reduce((a, l) => a + l.lineTotal, 0) * 100 + 1e-9) / 100 };
}

/** 送出：伺服器端重新計算所有價格（忽略 client 傳入的任何價格），SPO 額度在同一交易內預佔 */
export async function createOrder(ctx: PartnerCtx, raw: unknown) {
  const v = orderInputSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  await checkCustomer(ctx, v.data.customerId);
  const now = new Date();
  const order = await prisma.$transaction(async (tx) => {
    const lines = await priceLines(ctx, v.data, tx, now);
    const used = new Map<string, number>();
    for (const l of lines) if (l.spoId) used.set(l.spoId, (used.get(l.spoId) ?? 0) + l.qty);
    for (const [spoId, qty] of used) {
      const spo = await tx.specialPrice.findUnique({ where: { id: spoId }, select: { approvedQty: true, usedQty: true } });
      if (spo?.approvedQty != null) {
        // 條件式更新：額度不足時不扣（並發保護）
        const r = await tx.specialPrice.updateMany({ where: { id: spoId, usedQty: { lte: spo.approvedQty - qty } }, data: { usedQty: { increment: qty } } });
        if (r.count === 0) throw new Error("特價額度剛被使用完畢，請重新試算後再送出");
      } else await tx.specialPrice.update({ where: { id: spoId }, data: { usedQty: { increment: qty } } });
    }
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(now).replace(/-/g, "");
    return tx.distributorOrder.create({
      data: {
        number: `DO-${day}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        distributorId: ctx.distributorId, customerId: v.data.customerId, submittedById: ctx.userId, status: "PENDING", orderDate: now,
        total: Math.round(lines.reduce((a, l) => a + l.lineTotal, 0) * 100 + 1e-9) / 100, internalNote: v.data.note,
        lines: { create: lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: l.unitPrice, lineTotal: l.lineTotal, priceSource: l.source, spoId: l.spoId, priceBookVersion: l.priceBookVersion, tierLabel: l.tierLabel })) },
      },
      select: { id: true, number: true, total: true },
    });
  });
  await logAudit(ctx.userId, "CREATE", "DistributorOrder", order.id, { number: order.number, lines: v.data.lines.length, total: order.total }, ctx.distributorId);
  return order;
}

/** 代理商可見的訂單欄位（明確 select：沒有 priceSource/spoId/tierLabel/內部備註/審核人） */
const PARTNER_ORDER_SELECT = {
  id: true, number: true, status: true, orderDate: true, total: true, currency: true, rejectReason: true,
  customer: { select: { name: true, nameZh: true } },
  lines: { select: { id: true, qty: true, unitPrice: true, lineTotal: true, product: { select: { model: true, description: true } } } },
} as const;
export function listOrders(ctx: PartnerCtx) {
  return prisma.distributorOrder.findMany({ where: { distributorId: ctx.distributorId }, orderBy: { createdAt: "desc" }, take: 200, select: PARTNER_ORDER_SELECT });
}
export function getOrder(ctx: PartnerCtx, id: string) {
  return prisma.distributorOrder.findFirst({ where: { id: id.slice(0, 40), distributorId: ctx.distributorId }, select: PARTNER_ORDER_SELECT });
}
