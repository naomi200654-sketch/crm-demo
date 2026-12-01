/** Price Book 與 SPO 維護（內部）。ADMIN/MANAGER 可維護；SPO 生效需處長（ADMIN 或 isDivisionHead）核准；全部寫 AuditLog。 */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { isHead, PermissionError, seesAll, type SessionUser } from "@/lib/scope";
import { taipeiDay } from "./resolve";

const requireMaintainer = (s: SessionUser) => { if (!seesAll(s)) throw new PermissionError("只有管理者或主管可維護價格書與特價"); };
const requireHeadApprover = (s: SessionUser) => { if (!isHead(s)) throw new PermissionError("特價需由處長核准"); };

const dateStr = (label: string) => z.string({ error: `請輸入${label}` }).regex(/^\d{4}-\d{2}-\d{2}$/, `${label}格式需為 YYYY-MM-DD`);
const toDate = (s: string) => new Date(`${s}T00:00:00+08:00`);
const optInt = (label: string, max = 2_000_000_000) => z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number({ error: `${label}必須是數字` }).int(`${label}必須是整數`).min(0, `${label}不可為負`).max(max, `${label}過大`).optional());
const price = (label: string) => z.coerce.number({ error: `${label}必須是數字` }).min(0, `${label}不可為負`).max(100000, `${label}過大`);
const optPrice = (label: string) => z.preprocess((v) => (v === "" || v == null ? undefined : v), price(label).optional());
const id = (label: string) => z.string({ error: `請選擇${label}` }).min(1, `請選擇${label}`).max(40);

// ---------- Price Book ----------
export const priceBookSchema = z.object({
  name: z.string().trim().min(1, "請輸入名稱").max(80), effectiveDate: dateStr("生效日"),
  sourceFile: z.string().trim().max(160).optional(), note: z.string().trim().max(300).optional(),
});
export async function createPriceBook(s: SessionUser, raw: unknown) {
  requireMaintainer(s);
  const v = priceBookSchema.parse(raw);
  const eff = toDate(v.effectiveDate);
  if (await prisma.priceBook.findUnique({ where: { name_effectiveDate: { name: v.name, effectiveDate: eff } }, select: { id: true } })) throw new Error("同名稱與生效日的版本已存在");
  const b = await prisma.priceBook.create({ data: { name: v.name, kind: "EXTERNAL", effectiveDate: eff, sourceFile: v.sourceFile || null, note: v.note || null, status: "DRAFT", source: "MANUAL" }, select: { id: true } });
  await logAudit(s.userId, "CREATE", "PriceBook", b.id, { name: v.name, effectiveDate: v.effectiveDate });
  return b.id;
}
export const entrySchema = z.object({
  priceBookId: id("版本"), productId: id("料號"), distyCost: price("Disty Cost"),
  priceLt1k: optPrice("<1Ku"), price1to10k: optPrice("1–10Ku"), price11to30k: optPrice("11–30Ku"),
});
export async function upsertEntry(s: SessionUser, raw: unknown) {
  requireMaintainer(s);
  const v = entrySchema.parse(raw);
  const [b, p] = await Promise.all([prisma.priceBook.findUnique({ where: { id: v.priceBookId }, select: { id: true } }), prisma.product.findUnique({ where: { id: v.productId }, select: { id: true } })]);
  if (!b) throw new Error("找不到價格書版本");
  if (!p) throw new Error("找不到料號");
  const data = { distyCost: v.distyCost, priceLt1k: v.priceLt1k ?? null, price1to10k: v.price1to10k ?? null, price11to30k: v.price11to30k ?? null };
  const e = await prisma.priceBookEntry.upsert({ where: { priceBookId_productId: { priceBookId: v.priceBookId, productId: v.productId } }, create: { priceBookId: v.priceBookId, productId: v.productId, ...data }, update: data, select: { id: true } });
  await logAudit(s.userId, "UPDATE", "PriceBookEntry", e.id, { priceBookId: v.priceBookId, productId: v.productId, ...data });
}
/** 啟用（DRAFT→CURRENT，其餘 CURRENT 變 HISTORICAL）：處長操作，因為會直接改變所有代理商下單價 */
export async function activatePriceBook(s: SessionUser, bookId: string) {
  requireHeadApprover(s);
  const b = await prisma.priceBook.findUnique({ where: { id: id("版本").parse(bookId) }, select: { id: true, name: true, status: true, _count: { select: { entries: true } } } });
  if (!b) throw new Error("找不到價格書版本");
  if (b._count.entries === 0) throw new Error("此版本沒有任何價格，不能啟用");
  await prisma.$transaction([
    prisma.priceBook.updateMany({ where: { status: "CURRENT" }, data: { status: "HISTORICAL" } }),
    prisma.priceBook.update({ where: { id: b.id }, data: { status: "CURRENT" } }),
  ]);
  await logAudit(s.userId, "APPROVE", "PriceBook", b.id, { name: b.name, action: "activate" });
}

// ---------- SPO ----------
export const spoSchema = z.object({
  distributorId: id("代理商"), customerId: z.string().max(40).optional().transform((v) => v || null),
  projectName: z.string().trim().max(120).optional().transform((v) => v || null),
  productId: id("料號"), unitPrice: price("特價單價"),
  validFrom: dateStr("生效日"), validTo: z.string().optional().transform((v) => v || null).pipe(dateStr("到期日").nullable()),
  minQty: optInt("最小量"), maxQty: optInt("最大量"), approvedQty: optInt("核准數量"),
  note: z.string().trim().max(500).optional().transform((v) => v || null),
}).refine((v) => !v.validTo || v.validTo >= v.validFrom, { message: "到期日不可早於生效日", path: ["validTo"] })
  .refine((v) => v.minQty === undefined || v.maxQty === undefined || v.minQty <= v.maxQty, { message: "最小量不可大於最大量", path: ["maxQty"] });

async function checkRefs(v: z.infer<typeof spoSchema>) {
  const [d, p, c] = await Promise.all([
    prisma.distributor.findUnique({ where: { id: v.distributorId }, select: { id: true } }),
    prisma.product.findUnique({ where: { id: v.productId }, select: { id: true } }),
    v.customerId ? prisma.customer.findFirst({ where: { id: v.customerId, distributorId: v.distributorId }, select: { id: true } }) : Promise.resolve(true),
  ]);
  if (!d) throw new Error("找不到代理商");
  if (!p) throw new Error("找不到料號");
  if (!c) throw new Error("終端客戶必須是該代理商名下的客戶");
}

export async function createSpo(s: SessionUser, raw: unknown) {
  requireMaintainer(s);
  const v = spoSchema.parse(raw);
  await checkRefs(v);
  const row = await prisma.specialPrice.create({
    data: { distributorId: v.distributorId, customerId: v.customerId, projectName: v.projectName, productId: v.productId, newCost: v.unitPrice, validFrom: toDate(v.validFrom), validTo: v.validTo ? toDate(v.validTo) : null, minQty: v.minQty ?? null, maxQty: v.maxQty ?? null, approvedQty: v.approvedQty ?? null, note: v.note, status: "DRAFT", requestedById: s.userId, source: "MANUAL" },
    select: { id: true },
  });
  await logAudit(s.userId, "CREATE", "SpecialPrice", row.id, { distributorId: v.distributorId, productId: v.productId, unitPrice: v.unitPrice });
  return row.id;
}
/** 只有草稿/已駁回可修改；修改後回到草稿 */
export async function updateSpo(s: SessionUser, spoId: string, raw: unknown) {
  requireMaintainer(s);
  const cur = await prisma.specialPrice.findUnique({ where: { id: id("特價").parse(spoId) }, select: { id: true, status: true } });
  if (!cur) throw new Error("找不到特價");
  if (cur.status !== "DRAFT" && cur.status !== "REJECTED") throw new Error("只有草稿或已駁回的特價可修改");
  const v = spoSchema.parse(raw);
  await checkRefs(v);
  await prisma.specialPrice.update({ where: { id: cur.id }, data: { distributorId: v.distributorId, customerId: v.customerId, projectName: v.projectName, productId: v.productId, newCost: v.unitPrice, validFrom: toDate(v.validFrom), validTo: v.validTo ? toDate(v.validTo) : null, minQty: v.minQty ?? null, maxQty: v.maxQty ?? null, approvedQty: v.approvedQty ?? null, note: v.note, status: "DRAFT", rejectReason: null } });
  await logAudit(s.userId, "UPDATE", "SpecialPrice", cur.id, { unitPrice: v.unitPrice });
}
export async function submitSpo(s: SessionUser, spoId: string) {
  requireMaintainer(s);
  const r = await prisma.specialPrice.updateMany({ where: { id: id("特價").parse(spoId), status: "DRAFT" }, data: { status: "PENDING" } });
  if (r.count === 0) throw new Error("只有草稿可送審");
  await logAudit(s.userId, "UPDATE", "SpecialPrice", spoId, { status: "PENDING" });
}
export async function approveSpo(s: SessionUser, spoId: string) {
  requireHeadApprover(s);
  const r = await prisma.specialPrice.updateMany({ where: { id: id("特價").parse(spoId), status: "PENDING" }, data: { status: "APPROVED", approvedById: s.userId, approvedAt: new Date(), rejectReason: null } });
  if (r.count === 0) throw new Error("此特價不在待核准狀態");
  await logAudit(s.userId, "APPROVE", "SpecialPrice", spoId);
}
export async function rejectSpo(s: SessionUser, spoId: string, reason: string) {
  requireHeadApprover(s);
  const why = z.string({ error: "請填寫駁回原因" }).trim().min(1, "請填寫駁回原因").max(300).parse(reason);
  const r = await prisma.specialPrice.updateMany({ where: { id: id("特價").parse(spoId), status: "PENDING" }, data: { status: "REJECTED", approvedById: s.userId, approvedAt: new Date(), rejectReason: why } });
  if (r.count === 0) throw new Error("此特價不在待核准狀態");
  await logAudit(s.userId, "REJECT", "SpecialPrice", spoId, { reason: why });
}
/** 讓已過期的已核准特價標為「已失效」（依 Asia/Taipei 日期） */
export async function expireSpos(now = new Date()) {
  const rows = await prisma.specialPrice.findMany({ where: { status: "APPROVED", validTo: { not: null } }, select: { id: true, validTo: true } });
  const today = taipeiDay(now);
  const ids = rows.filter((r) => r.validTo && taipeiDay(r.validTo) < today).map((r) => r.id);
  if (ids.length) await prisma.specialPrice.updateMany({ where: { id: { in: ids } }, data: { status: "EXPIRED" } });
  return ids.length;
}

export function listPriceBooks() {
  return prisma.priceBook.findMany({ orderBy: { effectiveDate: "desc" }, select: { id: true, name: true, kind: true, effectiveDate: true, status: true, sourceFile: true, note: true, _count: { select: { entries: true } } } });
}
export function listSpos(s: SessionUser) {
  if (!seesAll(s)) throw new PermissionError();
  return prisma.specialPrice.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 300,
    select: { id: true, status: true, newCost: true, validFrom: true, validTo: true, minQty: true, maxQty: true, approvedQty: true, usedQty: true, projectName: true, note: true, rejectReason: true, approvedAt: true,
      distributor: { select: { id: true, name: true, code: true } }, customer: { select: { id: true, name: true } }, product: { select: { id: true, model: true } },
      requestedBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
  });
}
