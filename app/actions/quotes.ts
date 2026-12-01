"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { assertCanDelete, assertHead, PermissionError, scope, type SessionUser } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { fail, nextNumber, parseForm, zDate, zId, zInt, zNum, zOpt } from "@/lib/form";
import { parseDateInput, toDateInput, roundUnitPrice } from "@/lib/format";
import type { ActionResult } from "@/components/ui";

const NOT_FOUND = "找不到報價/訂單或無權存取";

async function load(s: SessionUser, id: string) {
  const q = await prisma.quoteOrder.findFirst({ where: { AND: [{ id }, scope.quoteOrder(s)] }, include: { order: { select: { id: true, status: true } } } });
  if (!q) throw new PermissionError(NOT_FOUND);
  return q;
}

const schema = z.object({
  customerId: zId("客戶"),
  opportunityId: zOpt("商機", 40),
  productId: zId("產品型號"),
  qty: zInt("數量", 1, 1_000_000_000),
  price: zNum("單價", 0, 100000),
  date: zDate("日期"),
  note: zOpt("備註", 500),
  erpDocType: zOpt("單別", 40),
  erpDocNo: zOpt("單號", 40),
  erpCustomerCode: zOpt("客戶代號", 20),
});

function withRoundedPrice<T extends { price: number }>(v: T): T {
  return { ...v, price: roundUnitPrice(v.price) };
}

function belowFloor(price: number, floor: number) {
  return roundUnitPrice(price) < roundUnitPrice(floor);
}

async function nextNumbers(prefix: string, count: number, db: Pick<typeof prisma, "quoteOrder"> = prisma) {
  const ym = toDateInput(new Date()).slice(0, 7).replace("-", "");
  const rows = await db.quoteOrder.findMany({ where: { number: { startsWith: `${prefix}-${ym}-` } }, select: { number: true } });
  const used = rows.map((r) => r.number);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = nextNumber(prefix, used, ym);
    out.push(n);
    used.push(n);
  }
  return out;
}

async function numberFor(prefix: string) {
  const ym = toDateInput(new Date()).slice(0, 7).replace("-", "");
  const rows = await prisma.quoteOrder.findMany({ where: { number: { startsWith: `${prefix}-${ym}-` } }, select: { number: true } });
  return nextNumber(prefix, rows.map((r) => r.number), ym);
}

async function validateRefs(s: SessionUser, v: z.infer<typeof schema>) {
  const customer = await prisma.customer.findFirst({ where: { AND: [{ id: v.customerId }, scope.customer(s)] }, select: { id: true, ownerId: true } });
  if (!customer) throw new Error("找不到客戶或無權存取");
  const product = await prisma.product.findUnique({ where: { id: v.productId }, select: { id: true, floorPrice: true, isActive: true } });
  if (!product) throw new Error("產品型號不正確");
  if (v.opportunityId) {
    const o = await prisma.opportunity.findFirst({ where: { AND: [{ id: v.opportunityId }, scope.opportunity(s)] }, select: { customerId: true } });
    if (!o) throw new Error("找不到商機或無權存取");
    if (o.customerId !== v.customerId) throw new Error("商機必須屬於同一客戶");
  }
  const date = parseDateInput(v.date);
  if (!date) throw new Error("日期格式不正確");
  return { customer, product, date };
}

/** 新增報價：單價低於底價 → 待處長核准 */
export async function createQuote(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const v = withRoundedPrice(parseForm(schema, fd));
    const { customer, product, date } = await validateRefs(s, v);
    const below = belowFloor(v.price, product.floorPrice);
    const q = await prisma.quoteOrder.create({
      data: {
        number: await numberFor("Q"), type: "QUOTE", customerId: v.customerId, opportunityId: v.opportunityId, productId: v.productId,
        qty: v.qty, price: v.price, status: below ? "PENDING_APPROVAL" : "PENDING", date, ownerId: customer.ownerId, note: v.note,
        floorAtQuote: below ? product.floorPrice : null, erpDocType: v.erpDocType, erpDocNo: v.erpDocNo, erpCustomerCode: v.erpCustomerCode,
      },
    });
    await logAudit(s.userId, "CREATE", "QuoteOrder", q.id, { number: q.number, type: "QUOTE", status: q.status, belowFloor: below });
    revalidatePath("/quotes");
    return { ok: true, message: q.id };
  } catch (e) {
    return fail(e);
  }
}

/** 直接新增訂單（例如 ERP 來源；不做底價檢查） */
export async function createOrder(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const v = withRoundedPrice(parseForm(schema, fd));
    const { customer, date } = await validateRefs(s, v);
    const q = await prisma.quoteOrder.create({
      data: {
        number: await numberFor("SO"), type: "ORDER", customerId: v.customerId, opportunityId: v.opportunityId, productId: v.productId,
        qty: v.qty, price: v.price, status: "CONFIRMED", date, ownerId: customer.ownerId, note: v.note,
        erpDocType: v.erpDocType, erpDocNo: v.erpDocNo, erpCustomerCode: v.erpCustomerCode,
      },
    });
    await logAudit(s.userId, "CREATE", "QuoteOrder", q.id, { number: q.number, type: "ORDER" });
    revalidatePath("/quotes");
    return { ok: true, message: q.id };
  } catch (e) {
    return fail(e);
  }
}

export async function updateQuoteOrder(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const q = await load(s, id);
    const v = withRoundedPrice(parseForm(schema, fd));
    const { customer, product, date } = await validateRefs(s, v);
    let status = q.status;
    let extra = {};
    if (q.type === "QUOTE") {
      if (q.status === "CANCELLED") throw new Error("已取消的報價不可修改");
      if (q.order && q.order.status !== "CANCELLED") throw new Error("報價已轉訂單，不可修改");
      const below = belowFloor(v.price, product.floorPrice);
      const changed = v.price !== roundUnitPrice(q.price) || v.productId !== q.productId;
      if (below && (changed || q.status === "REJECTED")) {
        status = "PENDING_APPROVAL";
        extra = { floorAtQuote: product.floorPrice, approvedById: null, approvedAt: null, approvalNote: null };
      } else if (!below && (q.status === "PENDING_APPROVAL" || q.status === "REJECTED")) {
        status = "PENDING";
        extra = { floorAtQuote: null, approvedById: null, approvedAt: null, approvalNote: null };
      }
    } else if (q.status !== "CONFIRMED") {
      throw new Error("僅「已確認」的訂單可修改");
    }
    await prisma.quoteOrder.update({
      where: { id },
      data: { customerId: v.customerId, opportunityId: v.opportunityId, productId: v.productId, qty: v.qty, price: v.price, date, note: v.note, status, ownerId: customer.ownerId, erpDocType: v.erpDocType, erpDocNo: v.erpDocNo, erpCustomerCode: v.erpCustomerCode, ...extra },
    });
    await logAudit(s.userId, "UPDATE", "QuoteOrder", id, { before: { price: q.price, qty: q.qty, status: q.status }, after: { price: v.price, qty: v.qty, status } });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${id}`);
    return { ok: true, message: id };
  } catch (e) {
    return fail(e);
  }
}

const TRANSITIONS: Record<string, Record<string, string[]>> = {
  QUOTE: { PENDING: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["CANCELLED"], PENDING_APPROVAL: ["CANCELLED"], REJECTED: ["CANCELLED"] },
  ORDER: { CONFIRMED: ["SHIPPED", "CANCELLED"] },
};

export async function setQuoteStatus(id: string, status: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const q = await load(s, id);
    if (!TRANSITIONS[q.type]?.[q.status]?.includes(status)) throw new Error("不允許的狀態變更");
    if (q.type === "QUOTE" && status === "CANCELLED" && q.order && q.order.status !== "CANCELLED") throw new Error("報價已轉訂單，請先取消訂單");
    const r = await prisma.quoteOrder.updateMany({ where: { id, status: q.status }, data: { status } });
    if (r.count === 0) throw new Error("狀態已被他人變更，請重新整理");
    await logAudit(s.userId, "UPDATE", "QuoteOrder", id, { status: { from: q.status, to: status } });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function convertToOrder(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const q = await load(s, id);
    if (q.type !== "QUOTE" || q.status !== "CONFIRMED") throw new Error("僅「已確認」的報價可轉訂單");
    if (q.order) throw new Error("此報價已轉過訂單");
    const o = await prisma.quoteOrder.create({
      data: {
        number: await numberFor("SO"), type: "ORDER", customerId: q.customerId, opportunityId: q.opportunityId, productId: q.productId,
        qty: q.qty, price: q.price, status: "CONFIRMED", date: new Date(), ownerId: q.ownerId, quoteId: q.id,
      },
    });
    await logAudit(s.userId, "CREATE", "QuoteOrder", o.id, { number: o.number, type: "ORDER", fromQuote: q.number });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${id}`);
    return { ok: true, message: o.id };
  } catch (e) {
    return fail(e);
  }
}

/** 處長核准／駁回特價 */
export async function decideQuote(id: string, decision: "APPROVE" | "REJECT", fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertHead(s);
    const q = await load(s, id);
    if (q.type !== "QUOTE" || q.status !== "PENDING_APPROVAL") throw new Error("此報價不在待核准狀態");
    const { note } = parseForm(z.object({ note: zOpt("核准備註", 300) }), fd);
    if (decision === "REJECT" && !note) throw new Error("駁回必須填寫原因");
    const r = await prisma.quoteOrder.updateMany({
      where: { id, status: "PENDING_APPROVAL" },
      data: { status: decision === "APPROVE" ? "PENDING" : "REJECTED", approvedById: s.userId, approvedAt: new Date(), approvalNote: note },
    });
    if (r.count === 0) throw new Error("此報價已被處理，請重新整理");
    await logAudit(s.userId, decision, "QuoteOrder", id, { number: q.number, price: q.price, floor: q.floorAtQuote, note });
    revalidatePath("/quotes");
    revalidatePath(`/quotes/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteQuoteOrder(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanDelete(s);
    const q = await load(s, id);
    if (q.type === "QUOTE") {
      if (!["PENDING", "REJECTED", "CANCELLED"].includes(q.status)) throw new Error("此狀態的報價不可刪除，請先取消");
      if (q.order) throw new Error("報價已有關聯訂單，不可刪除");
    } else if (q.status !== "CANCELLED") throw new Error("僅已取消的訂單可刪除");
    await prisma.quoteOrder.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "QuoteOrder", id, { number: q.number });
    revalidatePath("/quotes");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}


export type BatchQuoteResult = { ok: true; ids: string[] } | { ok: false; error: string };

/** 一次建立多筆單列 QuoteOrder（不改 schema）；共用客戶／日期等條件 */
export async function createQuotesBatchAction(input: {
  kind: "QUOTE" | "ORDER";
  customerId: string;
  opportunityId?: string | null;
  date: string;
  note?: string | null;
  erpDocType?: string | null;
  erpDocNo?: string | null;
  erpCustomerCode?: string | null;
  lines: { productId: string; qty: number; price: number }[];
}): Promise<BatchQuoteResult> {
  try {
    const s = await requireSession();
    if (!input.lines.length) return { ok: false, error: "請至少填寫一筆明細" };
    if (input.lines.length > 50) return { ok: false, error: "一次最多 50 筆料號" };
    const prefix = input.kind === "QUOTE" ? "Q" : "SO";
    const ids: string[] = [];
    await prisma.$transaction(async (tx) => {
      const numbers = await nextNumbers(prefix, input.lines.length, tx);
      for (let i = 0; i < input.lines.length; i++) {
        const line = input.lines[i]!;
        const v = withRoundedPrice({
          customerId: input.customerId,
          opportunityId: input.opportunityId ?? null,
          productId: line.productId,
          qty: line.qty,
          price: line.price,
          date: input.date,
          note: input.note ?? null,
          erpDocType: input.erpDocType ?? null,
          erpDocNo: input.erpDocNo ?? null,
          erpCustomerCode: input.erpCustomerCode ?? null,
        });
        const parsed = schema.safeParse(v);
        if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? `第 ${i + 1} 列資料不正確`);
        const { customer, product, date } = await validateRefs(s, parsed.data);
        const below = input.kind === "QUOTE" && belowFloor(parsed.data.price, product.floorPrice);
        const row = await tx.quoteOrder.create({
          data: {
            number: numbers[i]!,
            type: input.kind,
            customerId: parsed.data.customerId,
            opportunityId: parsed.data.opportunityId,
            productId: parsed.data.productId,
            qty: parsed.data.qty,
            price: parsed.data.price,
            status: input.kind === "ORDER" ? "CONFIRMED" : below ? "PENDING_APPROVAL" : "PENDING",
            date,
            ownerId: customer.ownerId,
            note: parsed.data.note,
            floorAtQuote: below ? product.floorPrice : null,
            erpDocType: parsed.data.erpDocType,
            erpDocNo: parsed.data.erpDocNo,
            erpCustomerCode: parsed.data.erpCustomerCode,
          },
        });
        ids.push(row.id);
      }
    }, { timeout: 20_000 });
    for (const id of ids) await logAudit(s.userId, "CREATE", "QuoteOrder", id, { type: input.kind, batch: true, count: ids.length });
    revalidatePath("/quotes");
    return { ok: true, ids };
  } catch (e) {
    const r = fail(e);
    return { ok: false, error: r.ok ? "發生未知錯誤" : r.error };
  }
}
