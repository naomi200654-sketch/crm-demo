"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { ensureCustomerCodes } from "@/lib/customers/code";
import { fail, parseForm, zDate, zEmailOpt, zNum, zOpt, zReq, zRegion } from "@/lib/form";
import { parseDateInput } from "@/lib/format";
import {
  assertCanDelete, isHead, assertCanManageDistributor, assertOwned, PermissionError, seesAll, type SessionUser,
} from "@/lib/scope";
import type { ActionResult } from "@/components/ui";

const optDate = (label: string) => zDate(label).optional().or(z.literal("")).transform((v) => v || null);

const distSchema = z.object({
  name: zReq("代理商名稱", 120),
  code: zReq("代碼", 32).transform((v) => v.toUpperCase()).refine((v) => /^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(v), "代理商代碼僅限大寫英文、數字、連字號與底線，如 D-HS-TW、D-WPG-TW"),
  region: zRegion,
  ownerId: z.string().max(40).optional().transform((v) => v || null),
  note: zOpt("備註", 1000),
  contractStart: optDate("合約起始日"),
  contractEnd: optDate("合約結束日"),
  paymentTerms: zOpt("付款條件", 40),
  creditLimit: zNum("信用額度", 0, 1e10),
  rebatePct: zNum("折讓率", 0, 100),
  isActive: z.string().optional(),
  portalSlug: z.string().max(40).optional().transform((v) => v || null).refine((v) => !v || /^[A-Za-z0-9_-]{2,40}$/.test(v), "入口代碼僅限英數、連字號與底線（2–40 字）"),
  brandColor: z.string().max(7).optional().transform((v) => v || null).refine((v) => !v || /^#[0-9a-fA-F]{6}$/.test(v), "品牌色需為 #RRGGBB"),
  logo: z.string().max(200).optional().transform((v) => v || null).refine((v) => !v || (/^\/[A-Za-z0-9_./-]+$/.test(v) && !v.includes("..") && !v.startsWith("//")), "Logo 需為本機路徑（例：/logos/Hongshuo.png）"),
});

async function checkOwner(ownerId: string | null) {
  if (!ownerId) return;
  const u = await prisma.user.findFirst({ where: { id: ownerId, isActive: true, role: { in: ["ADMIN", "MANAGER", "REP"] } }, select: { id: true } });
  if (!u) throw new Error("負責業務不正確");
}

function toData(d: z.infer<typeof distSchema>) {
  const contractStart = parseDateInput(d.contractStart);
  const contractEnd = parseDateInput(d.contractEnd);
  if (contractStart && contractEnd && contractEnd < contractStart) throw new Error("合約結束日不可早於起始日");
  return {
    name: d.name, code: d.code, region: d.region, ownerId: d.ownerId, note: d.note,
    contractStart, contractEnd, paymentTerms: d.paymentTerms, creditLimit: d.creditLimit,
    rebateRate: Math.round(d.rebatePct * 100) / 10000,
    isActive: d.isActive === "on",
    portalSlug: d.portalSlug ?? d.code, brandColor: d.brandColor, logo: d.logo,
  };
}

async function checkSlug(slug: string, exceptId?: string) {
  const dup = await prisma.distributor.findFirst({ where: { portalSlug: slug, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (dup) throw new Error("入口代碼已被其他代理商使用");
}

export async function createDistributor(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanManageDistributor(s);
    const d = parseForm(distSchema, fd);
    await checkOwner(d.ownerId);
    if (await prisma.distributor.findUnique({ where: { code: d.code }, select: { id: true } })) throw new Error("代理商代碼已存在");
    await checkSlug(d.portalSlug ?? d.code);
    const r = await prisma.distributor.create({ data: toData(d) });
    await logAudit(s.userId, "CREATE", "Distributor", r.id, { name: r.name });
    revalidatePath("/distributors");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function updateDistributor(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanManageDistributor(s);
    const d = parseForm(distSchema, fd);
    await checkOwner(d.ownerId);
    const dup = await prisma.distributor.findFirst({ where: { code: d.code, id: { not: id } }, select: { id: true } });
    if (dup) throw new Error("代理商代碼已存在");
    await checkSlug(d.portalSlug ?? d.code, id);
    await prisma.distributor.update({ where: { id }, data: toData(d) });
    await logAudit(s.userId, "UPDATE", "Distributor", id, { name: d.name });
    revalidatePath("/distributors");
    revalidatePath(`/distributors/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function transferDistributor(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanManageDistributor(s);
    const { ownerId } = parseForm(z.object({ ownerId: zReq("新負責業務", 40) }), fd);
    await checkOwner(ownerId);
    const cur = await prisma.distributor.findUnique({ where: { id }, select: { ownerId: true } });
    if (!cur) throw new PermissionError("找不到資料");
    await prisma.distributor.update({ where: { id }, data: { ownerId } });
    await logAudit(s.userId, "TRANSFER", "Distributor", id, { from: cur.ownerId, to: ownerId });
    revalidatePath("/distributors");
    revalidatePath(`/distributors/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDistributor(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanManageDistributor(s);
    assertCanDelete(s);
    const d = await prisma.distributor.findUnique({
      where: { id },
      select: { name: true, _count: { select: { customers: true, users: true, shipments: true, posSales: true, openings: true } } },
    });
    if (!d) throw new PermissionError("找不到資料");
    if (d._count.customers) throw new Error("此代理商名下仍有客戶，無法刪除；請先移轉客戶或改為停用");
    if (d._count.users || d._count.shipments || d._count.posSales || d._count.openings)
      throw new Error("此代理商已有帳號、出貨、POS 或期初庫存資料，無法刪除；請改為停用");
    await prisma.distributor.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "Distributor", id, { name: d.name });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/distributors");
  redirect("/distributors");
}

// ---------------- 代理商聯絡人 ----------------
const contactSchema = z.object({
  name: zReq("姓名", 80),
  title: zOpt("職稱", 80),
  email: zEmailOpt,
  phone: zOpt("電話", 40),
  isPrimary: z.string().optional(),
});

async function loadDist(s: SessionUser, distributorId: string) {
  const d = await prisma.distributor.findUnique({ where: { id: distributorId }, select: { ownerId: true } });
  if (!d) throw new PermissionError("找不到資料或無權存取");
  assertOwned(s, d.ownerId);
  return d;
}

export async function createDistContact(distributorId: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    await loadDist(s, distributorId);
    const d = parseForm(contactSchema, fd);
    const c = await prisma.distributorContact.create({ data: { distributorId, name: d.name, title: d.title, email: d.email, phone: d.phone, isPrimary: d.isPrimary === "on" } });
    await logAudit(s.userId, "CREATE", "DistributorContact", c.id, { distributorId });
    revalidatePath(`/distributors/${distributorId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

async function loadDistContact(s: SessionUser, id: string) {
  const c = await prisma.distributorContact.findUnique({ where: { id }, select: { distributorId: true } });
  if (!c) throw new PermissionError("找不到資料或無權存取");
  await loadDist(s, c.distributorId);
  return c;
}

export async function updateDistContact(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const c = await loadDistContact(s, id);
    const d = parseForm(contactSchema, fd);
    await prisma.distributorContact.update({ where: { id }, data: { name: d.name, title: d.title, email: d.email, phone: d.phone, isPrimary: d.isPrimary === "on" } });
    await logAudit(s.userId, "UPDATE", "DistributorContact", id, { distributorId: c.distributorId });
    revalidatePath(`/distributors/${c.distributorId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDistContact(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanDelete(s);
    if (!seesAll(s)) throw new PermissionError();
    const c = await loadDistContact(s, id);
    await prisma.distributorContact.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "DistributorContact", id, { distributorId: c.distributorId });
    revalidatePath(`/distributors/${c.distributorId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 處長確認代理商 Owner／區域（ownerConfirmed=true） */
export async function confirmDistributorOwner(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    if (!isHead(s)) throw new PermissionError("僅處長可確認");
    const d = await prisma.distributor.findUnique({ where: { id }, select: { id: true, ownerId: true, region: true } });
    if (!d) throw new Error("找不到代理商");
    await prisma.distributor.update({ where: { id }, data: { ownerConfirmed: true } });
    await logAudit(s.userId, "APPROVE", "Distributor", id, { ownerConfirmed: true, ownerId: d.ownerId, region: d.region }, id);
    revalidatePath("/distributors"); revalidatePath(`/distributors/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 2026-12-03 會議：代理商基本資料（訂單抬頭／Bill to／Ship to／付款條件／交易條件）與客戶代碼前綴。管理者設定一次，每張訂單自動帶入 */
const profileSchema = z.object({
  legalName: z.string().trim().max(200).optional().transform((v) => v || null),
  companyAddress: z.string().trim().max(500).optional().transform((v) => v || null),
  billTo: z.string().trim().max(500).optional().transform((v) => v || null),
  shipTo: z.string().trim().max(500).optional().transform((v) => v || null),
  paymentTerms: z.string().trim().max(120).optional().transform((v) => v || null),
  incoterms: z.string().trim().max(120).optional().transform((v) => v || null),
  customerCodePrefix: z.string().trim().toUpperCase().optional().transform((v) => v || null)
    .refine((v) => v === null || /^[A-Z]$/.test(v), "客戶代碼前綴需為 1 個英文字母（例：O、F、P）"),
});
export async function updateDistributorProfile(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanManageDistributor(s);
    const d = profileSchema.parse(Object.fromEntries(["legalName", "companyAddress", "billTo", "shipTo", "paymentTerms", "incoterms", "customerCodePrefix"].map((k) => [k, String(fd.get(k) ?? "")])));
    if (d.customerCodePrefix) {
      const dup = await prisma.distributor.findFirst({ where: { customerCodePrefix: d.customerCodePrefix, id: { not: id } }, select: { name: true } });
      if (dup) throw new Error(`前綴「${d.customerCodePrefix}」已被 ${dup.name} 使用，請換一個字母`);
    }
    await prisma.distributor.update({ where: { id }, data: d });
    // 已有代碼的客戶不改號；只替沒有代碼的客戶補編
    const n = await ensureCustomerCodes(prisma, id);
    await logAudit(s.userId, "UPDATE", "Distributor", id, { profile: true, prefix: d.customerCodePrefix, coded: n });
    revalidatePath(`/distributors/${id}`);
    return { ok: true, message: n ? `已儲存，並補編 ${n} 個客戶代碼` : "已儲存" } as ActionResult;
  } catch (e) {
    return fail(e);
  }
}
export async function backfillCustomerCodes(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanManageDistributor(s);
    const d = await prisma.distributor.findUnique({ where: { id }, select: { customerCodePrefix: true } });
    if (!d?.customerCodePrefix) throw new Error("請先設定客戶代碼前綴");
    const n = await ensureCustomerCodes(prisma, id);
    await logAudit(s.userId, "UPDATE", "Distributor", id, { backfillCodes: n });
    revalidatePath(`/distributors/${id}`);
    return { ok: true, message: n ? `已補編 ${n} 個客戶代碼` : "所有客戶都已有代碼" } as ActionResult;
  } catch (e) {
    return fail(e);
  }
}
