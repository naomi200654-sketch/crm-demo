import { z } from "zod";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { currentBookFor, resolvePrice, PriceError } from "@/lib/pricing/resolve";
import type { PartnerCtx } from "@/lib/partner/tenant";
import { calcLineTotal, formatCurrency, roundUnitPrice } from "@/lib/format";
import { distributorApprovers, distributorReviewers, notifyUsers, partnerBase } from "@/lib/notify";
import { matchQuotesForLines } from "@/lib/erp-quotes/service";

/**
 * 代理商下單（規格「代理商不顯示金額」的明確例外）：
 * 只回傳「該代理商自己的進貨單價」（SPO 或 Price Book Disty Cost）。
 * 底價、<1Ku/1–10Ku/11–30Ku 終端參考價、其他代理商價格、SPO 編號/來源/額度、毛利、商機、ERP 報價單號一律不回傳。
 */
const MAX_LINES = 50;

const lineSchema = z.object({
  // 2026-12-02 會議：每一行各自的終端客戶（必填、須為已報備核准的自家客戶）
  customerId: z.string().max(40).optional().transform((v) => v || null),
  productId: z.string({ error: "請選擇料號" }).min(1, "請選擇料號").max(40),
  qty: z.coerce.number({ error: "數量必須是數字" }).int("數量必須是整數").min(1, "數量需大於 0").max(100_000_000, "數量過大"),
});
export const orderInputSchema = z.object({
  /** 舊版相容：整張單的預設客戶（行未指定客戶時沿用） */
  customerId: z.string().max(40).optional().transform((v) => v || null),
  note: z.string().trim().max(300, "備註最多 300 字").optional().transform((v) => v || null),
  // 未知欄位（unitPrice、distributorId、spoId、lineTotal、quoteNo…）會被 zod 丟棄
  lines: z.array(lineSchema).min(1, "請至少填寫一行明細").max(MAX_LINES, `明細最多 ${MAX_LINES} 行`),
}).transform((v) => ({ ...v, lines: v.lines.map((l) => ({ ...l, customerId: l.customerId ?? v.customerId })) }));
export type OrderInput = z.input<typeof orderInputSchema>;
type ParsedOrder = z.output<typeof orderInputSchema>;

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

/**
 * 可下單的終端客戶（2026-12-02 會議：客戶要先報備、業務核准後才能下單）：
 * 自家代理商名下的正式客戶 = 報備核准時建立，或由原廠匯入的既有名單（視同已核准）。
 * 報備待審／駁回的客戶不會建立 Customer，因此選不到；狀態為「暫停」的客戶也排除。
 */
const orderableCustomerWhere = (distributorId: string) => ({ distributorId, status: { not: "PAUSED" } });
export function listOrderCustomers(ctx: PartnerCtx) {
  return prisma.customer.findMany({ where: orderableCustomerWhere(ctx.distributorId), orderBy: { name: "asc" }, take: 1000, select: { id: true, name: true, nameZh: true } });
}

async function checkCustomers(ctx: PartnerCtx, ids: (string | null)[], requireAll: boolean) {
  if (requireAll && ids.some((x) => !x)) throw new Error("每一行都必須選擇終端客戶（客戶需先完成報備並經業務核准）");
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return;
  const ok = await prisma.customer.findMany({ where: { AND: [{ id: { in: uniq } }, orderableCustomerWhere(ctx.distributorId)] }, select: { id: true } });
  if (ok.length !== uniq.length) throw new Error("找不到此終端客戶（需為已報備核准的客戶）");
}

type Priced = { productId: string; customerId: string | null; model: string; qty: number; unitPrice: number; lineTotal: number; source: "SPO" | "PB"; spoId: string | null; priceBookVersion: string; tierLabel: string };

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
/** 逐行定價（每行用自己的終端客戶套客戶專屬 SPO）；同一 SPO 的多行會累計已預佔量 */
async function priceLines(ctx: PartnerCtx, input: ParsedOrder, db: Tx | typeof prisma, date: Date): Promise<Priced[]> {
  const ids = [...new Set(input.lines.map((l) => l.productId))];
  const prods = await db.product.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, model: true } });
  const pm = new Map(prods.map((p) => [p.id, p.model]));
  const extra: Record<string, number> = {};
  const out: Priced[] = [];
  for (const l of input.lines) {
    const model = pm.get(l.productId);
    if (!model) throw new Error("料號不存在或已停用");
    let r;
    try { r = await resolvePrice({ distributorId: ctx.distributorId, productId: l.productId, qty: l.qty, date, customerId: l.customerId }, db, extra); }
    catch (e) { if (e instanceof PriceError) throw new Error(`${model}：${e.message}`); throw e; }
    if (r.spoId) extra[r.spoId] = (extra[r.spoId] ?? 0) + l.qty;
    out.push({ productId: l.productId, customerId: l.customerId, model, qty: l.qty, unitPrice: roundUnitPrice(r.unitPrice), lineTotal: calcLineTotal(r.unitPrice, l.qty), source: r.source, spoId: r.spoId ?? null, priceBookVersion: r.priceBookVersion, tierLabel: r.tierLabel });
  }
  return out;
}

/** 即時試算（唯讀）。回傳只有 { productId, customerId, qty, unitPrice, lineTotal } 與合計 */
export async function quoteOrder(ctx: PartnerCtx, raw: unknown) {
  const v = orderInputSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  await checkCustomers(ctx, v.data.lines.map((l) => l.customerId), false);
  const lines = await priceLines(ctx, v.data, prisma, new Date());
  return { lines: lines.map((l) => ({ productId: l.productId, customerId: l.customerId, qty: l.qty, unitPrice: l.unitPrice, lineTotal: l.lineTotal })), total: Math.round(lines.reduce((a, l) => a + l.lineTotal, 0) * 100 + 1e-9) / 100 };
}

/** 行序號：主單號 + "-" + 4 碼（ERP 可逐行拆單） */
export const subNumberOf = (number: string, lineNo: number) => `${number}-${String(lineNo).padStart(4, "0")}`;

/**
 * 送出：伺服器端重新計算所有價格（忽略 client 傳入的任何價格），SPO 額度在同一交易內預佔。
 * 兩段審核：KEYER（下單人員）送出 → DIST_REVIEW 待代理商主管核准；APPROVER（代理商主管）送出 → 直接 PENDING 待原廠業務審核。
 * 報價單號（ERP）於送出時自動比對寫入內部欄位，代理商不可見。
 */
export async function createOrder(ctx: PartnerCtx, raw: unknown) {
  const v = orderInputSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  await checkCustomers(ctx, v.data.lines.map((l) => l.customerId), true);
  const me = await prisma.user.findFirst({ where: { id: ctx.userId, distributorId: ctx.distributorId, role: "DISTRIBUTOR", isActive: true }, select: { partnerRole: true, name: true } });
  if (!me) throw new Error("帳號無效");
  const isApprover = me.partnerRole === "APPROVER";
  if (!isApprover && !(await prisma.user.count({ where: { distributorId: ctx.distributorId, role: "DISTRIBUTOR", partnerRole: "APPROVER", isActive: true } })))
    throw new Error("貴公司尚未設定可核准訂單的主管帳號，請聯絡原廠業務設定後再送出");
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
    const quotes = await matchQuotesForLines(tx, ctx.distributorId, lines, now);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(now).replace(/-/g, "");
    const number = `DO-${day}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const custs = [...new Set(lines.map((l) => l.customerId))];
    return tx.distributorOrder.create({
      data: {
        number,
        distributorId: ctx.distributorId, customerId: custs.length === 1 ? custs[0] : null, submittedById: ctx.userId, orderDate: now,
        status: isApprover ? "PENDING" : "DIST_REVIEW",
        ...(isApprover ? { distApprovedById: ctx.userId, distApprovedAt: now } : {}),
        total: Math.round(lines.reduce((a, l) => a + l.lineTotal, 0) * 100 + 1e-9) / 100, internalNote: v.data.note,
        lines: { create: lines.map((l, i) => ({
          lineNo: i + 1, subNumber: subNumberOf(number, i + 1), customerId: l.customerId,
          productId: l.productId, qty: l.qty, unitPrice: l.unitPrice, lineTotal: l.lineTotal, priceSource: l.source, spoId: l.spoId, priceBookVersion: l.priceBookVersion, tierLabel: l.tierLabel,
          erpQuoteId: quotes[i].quote?.id ?? null, quoteNo: quotes[i].quote?.quoteNo ?? null, quoteMatch: quotes[i].how,
        })) },
      },
      select: { id: true, number: true, total: true, status: true },
    });
  });
  await logAudit(ctx.userId, "CREATE", "DistributorOrder", order.id, { number: order.number, lines: v.data.lines.length, total: order.total, status: order.status }, ctx.distributorId);
  const base = await partnerBase(ctx.distributorId);
  if (order.status === "DIST_REVIEW") {
    await notifyUsers(await distributorApprovers(ctx.distributorId), { kind: "ORDER_NEEDS_DIST_APPROVAL", title: `訂單 ${order.number} 待您核准`, body: `${me.name} 送出訂單，合計 ${formatCurrency(order.total)}，請核准後才會送交原廠。`, link: base ? `${base}/orders/${order.id}` : null });
  } else {
    await notify原廠NewOrder(ctx.distributorId, order.id, order.number, order.total);
  }
  return order;
}

async function notify原廠NewOrder(distributorId: string, id: string, number: string, total: number) {
  try { await notify原廠Inner(distributorId, id, number, total); } catch (e) { console.error("[notify] order", e); }
}
async function notify原廠Inner(distributorId: string, id: string, number: string, total: number) {
  const d = await prisma.distributor.findUnique({ where: { id: distributorId }, select: { name: true } });
  await notifyUsers(await distributorReviewers(distributorId), { kind: "ORDER_SUBMITTED", title: `代理商訂單待審：${number}`, body: `${d?.name ?? "代理商"} 送出訂單（已經代理商主管核准），合計 ${formatCurrency(total)}。`, link: `/distributor-orders#${id}` });
}

/** 代理商主管核准／駁回（只能處理自家、狀態為 DIST_REVIEW 的訂單） */
async function requireApprover(ctx: PartnerCtx) {
  const me = await prisma.user.findFirst({ where: { id: ctx.userId, distributorId: ctx.distributorId, role: "DISTRIBUTOR", isActive: true }, select: { partnerRole: true } });
  if (me?.partnerRole !== "APPROVER") throw new Error("只有代理商主管帳號可以核准訂單");
}
export async function distApproveOrder(ctx: PartnerCtx, id: string) {
  await requireApprover(ctx);
  const o = await prisma.distributorOrder.findFirst({ where: { id: String(id).slice(0, 40), distributorId: ctx.distributorId }, select: { id: true, number: true, total: true } });
  if (!o) throw new Error("找不到此訂單");
  const r = await prisma.distributorOrder.updateMany({ where: { id: o.id, distributorId: ctx.distributorId, status: "DIST_REVIEW" }, data: { status: "PENDING", distApprovedById: ctx.userId, distApprovedAt: new Date() } });
  if (r.count === 0) throw new Error("此訂單已處理過");
  await logAudit(ctx.userId, "APPROVE", "DistributorOrder", o.id, { number: o.number, stage: "DIST" }, ctx.distributorId);
  await notify原廠NewOrder(ctx.distributorId, o.id, o.number, o.total);
}
export async function distRejectOrder(ctx: PartnerCtx, id: string, reason: string) {
  await requireApprover(ctx);
  const why = z.string({ error: "請填寫駁回原因" }).trim().min(1, "請填寫駁回原因").max(300).parse(reason);
  const o = await prisma.distributorOrder.findFirst({ where: { id: String(id).slice(0, 40), distributorId: ctx.distributorId }, select: { id: true, number: true, submittedById: true, lines: { select: { spoId: true, qty: true } } } });
  if (!o) throw new Error("找不到此訂單");
  await prisma.$transaction(async (tx) => {
    const r = await tx.distributorOrder.updateMany({ where: { id: o.id, distributorId: ctx.distributorId, status: "DIST_REVIEW" }, data: { status: "REJECTED", rejectStage: "DIST", rejectReason: why } });
    if (r.count === 0) throw new Error("此訂單已處理過");
    for (const l of o.lines) if (l.spoId) await tx.specialPrice.updateMany({ where: { id: l.spoId, usedQty: { gte: l.qty } }, data: { usedQty: { decrement: l.qty } } });
  });
  await logAudit(ctx.userId, "REJECT", "DistributorOrder", o.id, { number: o.number, stage: "DIST", reason: why }, ctx.distributorId);
  const base = await partnerBase(ctx.distributorId);
  await notifyUsers([o.submittedById], { kind: "ORDER_DIST_REJECTED", title: `訂單 ${o.number} 被主管退回`, body: `理由：${why}`, link: base ? `${base}/orders/${o.id}` : null });
}

/** 代理商可見的訂單欄位（明確 select：沒有 priceSource/spoId/tierLabel/內部備註/原廠審核人姓名、報價單號） */
const PARTNER_ORDER_SELECT = {
  id: true, number: true, status: true, orderDate: true, total: true, currency: true, rejectReason: true, rejectStage: true, distApprovedAt: true,
  customer: { select: { name: true, nameZh: true } },
  submittedBy: { select: { name: true } }, distApprovedBy: { select: { name: true } }, reviewedAt: true, distributor: { select: { name: true } },
  lines: { orderBy: { lineNo: "asc" }, select: { id: true, lineNo: true, subNumber: true, qty: true, unitPrice: true, lineTotal: true, customer: { select: { name: true, nameZh: true } }, product: { select: { model: true, description: true } } } },
} as const;
export function listOrders(ctx: PartnerCtx) {
  return prisma.distributorOrder.findMany({ where: { distributorId: ctx.distributorId }, orderBy: { createdAt: "desc" }, take: 200, select: PARTNER_ORDER_SELECT });
}
export function getOrder(ctx: PartnerCtx, id: string) {
  return prisma.distributorOrder.findFirst({ where: { id: id.slice(0, 40), distributorId: ctx.distributorId }, select: PARTNER_ORDER_SELECT });
}

/** 目前登入者的代理商角色（APPROVER 主管 / KEYER 下單人員） */
export async function myPartnerRole(ctx: PartnerCtx): Promise<"APPROVER" | "KEYER"> {
  const u = await prisma.user.findFirst({ where: { id: ctx.userId, distributorId: ctx.distributorId }, select: { partnerRole: true } });
  return u?.partnerRole === "APPROVER" ? "APPROVER" : "KEYER";
}
