"use server";

import { ensureCustomerCodesSafe } from "@/lib/customers/code";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { fail, parseForm, zEmailOpt, zOpt, zReq, zRegion } from "@/lib/form";
import { findDuplicateCustomers, normalizeName, type DupMatch } from "@/lib/customer-match";
import {
  assertCanDelete, assertCanTransfer, assertInternal, assertOwned, PermissionError, seesAll, type SessionUser,
} from "@/lib/scope";
import type { ActionResult } from "@/components/ui";

export type CustomerResult = ActionResult | { ok: false; error: string; dups: DupMatch[]; canLink: boolean };

const customerSchema = z.object({
  name: zReq("客戶名稱（英）", 120),
  nameZh: zOpt("客戶名稱（中）", 120),
  region: zRegion,
  distributorId: z.string().max(40).optional().transform((v) => v || null),
  contact: zOpt("聯絡窗口", 200),
  tier: z.enum(["A", "B", "C"], { error: "等級不正確" }),
  status: z.enum(["REGISTERED", "DEVELOPING", "ACTIVE", "PAUSED"], { error: "狀態不正確" }),
  note: zOpt("備註", 1000),
  ownerId: z.string().max(40).optional(),
  confirmDup: z.string().optional(),
});

async function pickOwner(s: SessionUser, ownerId: string | undefined): Promise<string> {
  if (s.role === "REP") return s.userId;
  if (!ownerId) throw new Error("請選擇負責業務");
  const u = await prisma.user.findFirst({ where: { id: ownerId, isActive: true, role: { in: ["ADMIN", "MANAGER", "REP"] } }, select: { id: true } });
  if (!u) throw new Error("負責業務不正確");
  return u.id;
}

/** 疑似重複檢查；回傳 null 表示可繼續 */
async function dupCheck(s: SessionUser, d: z.infer<typeof customerSchema>, excludeId?: string): Promise<CustomerResult | null> {
  const matches = await findDuplicateCustomers([d.name, d.nameZh], excludeId);
  if (!matches.length) return null;
  let distName: string | null = null;
  if (d.distributorId) {
    const dist = await prisma.distributor.findUnique({ where: { id: d.distributorId }, select: { name: true } });
    if (!dist) throw new Error("代理商不正確");
    distName = dist.name;
  }
  const clash = matches.find((m) => m.exact && m.distributorName !== distName);
  if (clash) {
    throw new Error(`同一客戶僅能歸屬一家代理商：「${clash.name}」已登錄於${clash.distributorName ?? "直銷"}（負責業務：${clash.ownerName}）`);
  }
  if (d.confirmDup === "on") return null;
  return {
    ok: false,
    error: "發現疑似重複的客戶，請確認後勾選「已確認非重複，仍要儲存」再送出。",
    dups: matches,
    canLink: seesAll(s),
  };
}

async function checkDistributor(id: string | null) {
  if (!id) return;
  const d = await prisma.distributor.findUnique({ where: { id }, select: { id: true } });
  if (!d) throw new Error("代理商不正確");
}

export async function createCustomer(fd: FormData): Promise<CustomerResult> {
  try {
    const s = await requireSession();
    assertInternal(s);
    const d = parseForm(customerSchema, fd);
    await checkDistributor(d.distributorId);
    const ownerId = await pickOwner(s, d.ownerId);
    const dup = await dupCheck(s, d);
    if (dup) return dup;
    const c = await prisma.customer.create({
      data: { name: d.name, nameZh: d.nameZh, region: d.region, distributorId: d.distributorId, contact: d.contact, tier: d.tier, status: d.status, note: d.note, ownerId },
    });
    await ensureCustomerCodesSafe(c.distributorId); // 自動編客戶代碼
    await logAudit(s.userId, "CREATE", "Customer", c.id, { name: c.name });
    revalidatePath("/customers");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCustomer(id: string, fd: FormData): Promise<CustomerResult> {
  try {
    const s = await requireSession();
    const cur = await prisma.customer.findUnique({ where: { id }, select: { ownerId: true } });
    if (!cur) throw new PermissionError("找不到資料或無權存取");
    assertOwned(s, cur.ownerId);
    const d = parseForm(customerSchema, fd);
    await checkDistributor(d.distributorId);
    const dup = await dupCheck(s, d, id);
    if (dup) return dup;
    await prisma.customer.update({
      where: { id },
      data: { name: d.name, nameZh: d.nameZh, region: d.region, distributorId: d.distributorId, contact: d.contact, tier: d.tier, status: d.status, note: d.note },
    });
    await logAudit(s.userId, "UPDATE", "Customer", id, { name: d.name });
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCustomer(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanDelete(s);
    const c = await prisma.customer.findUnique({
      where: { id },
      select: { name: true, _count: { select: { opportunities: true, quoteOrders: true, visits: true, posSales: true } } },
    });
    if (!c) throw new PermissionError("找不到資料");
    const n = c._count;
    if (n.opportunities || n.quoteOrders || n.visits || n.posSales)
      throw new Error("此客戶已有商機、報價/訂單、拜訪或 POS 紀錄，無法刪除；請改為「暫停」");
    await prisma.customer.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "Customer", id, { name: c.name });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/customers");
  redirect("/customers");
}

export async function transferCustomer(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanTransfer(s);
    const { ownerId } = parseForm(z.object({ ownerId: zReq("新負責業務", 40) }), fd);
    const u = await prisma.user.findFirst({ where: { id: ownerId, isActive: true, role: { in: ["ADMIN", "MANAGER", "REP"] } }, select: { id: true } });
    if (!u) throw new Error("新負責業務不正確");
    const cur = await prisma.customer.findUnique({ where: { id }, select: { ownerId: true } });
    if (!cur) throw new PermissionError("找不到資料");
    await prisma.$transaction([
      prisma.customer.update({ where: { id }, data: { ownerId } }),
      prisma.opportunity.updateMany({ where: { customerId: id }, data: { ownerId } }),
      prisma.quoteOrder.updateMany({ where: { customerId: id }, data: { ownerId } }),
      prisma.visit.updateMany({ where: { customerId: id, done: false }, data: { ownerId } }),
    ]);
    await logAudit(s.userId, "TRANSFER", "Customer", id, { from: cur.ownerId, to: ownerId });
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------- 聯絡人 ----------------
const contactSchema = z.object({
  name: zReq("姓名", 80),
  title: zOpt("職稱", 80),
  email: zEmailOpt,
  phone: zOpt("電話", 40),
});

export async function createContact(customerId: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { ownerId: true } });
    if (!c) throw new PermissionError("找不到資料或無權存取");
    assertOwned(s, c.ownerId);
    const d = parseForm(contactSchema, fd);
    const ct = await prisma.contact.create({ data: { customerId, ...d } });
    await logAudit(s.userId, "CREATE", "Contact", ct.id, { customerId });
    revalidatePath(`/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

async function loadContact(s: SessionUser, id: string) {
  const ct = await prisma.contact.findUnique({ where: { id }, select: { customerId: true, customer: { select: { ownerId: true } } } });
  if (!ct) throw new PermissionError("找不到資料或無權存取");
  assertOwned(s, ct.customer.ownerId);
  return ct;
}

export async function updateContact(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const ct = await loadContact(s, id);
    const d = parseForm(contactSchema, fd);
    await prisma.contact.update({ where: { id }, data: d });
    await logAudit(s.userId, "UPDATE", "Contact", id, { customerId: ct.customerId });
    revalidatePath(`/customers/${ct.customerId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteContact(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanDelete(s);
    const ct = await loadContact(s, id);
    await prisma.contact.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "Contact", id, { customerId: ct.customerId });
    revalidatePath(`/customers/${ct.customerId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 客戶別名（例：歐宇／歐語）：重複比對與搜尋都會納入。負責業務／主管／管理者可維護。 */
export async function addCustomerAlias(customerId: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertInternal(s);
    const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { ownerId: true } });
    if (!c) throw new PermissionError("找不到資料或無權存取");
    assertOwned(s, c.ownerId);
    const { alias } = parseForm(z.object({ alias: zReq("別名", 80) }), fd);
    const normalized = normalizeName(alias);
    if (normalized.length < 2) throw new Error("別名太短");
    const dup = await prisma.customerAlias.findFirst({ where: { customerId, normalized }, select: { id: true } });
    if (dup) throw new Error("此別名已存在");
    const a = await prisma.customerAlias.create({ data: { customerId, alias: alias.trim(), normalized, source: "MANUAL" } });
    await logAudit(s.userId, "CREATE", "CustomerAlias", a.id, { customerId, alias: alias.trim() });
    revalidatePath(`/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCustomerAlias(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertInternal(s);
    const a = await prisma.customerAlias.findUnique({ where: { id }, select: { id: true, alias: true, customerId: true, customer: { select: { ownerId: true } } } });
    if (!a) throw new PermissionError("找不到資料或無權存取");
    assertOwned(s, a.customer.ownerId);
    await prisma.customerAlias.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "CustomerAlias", id, { customerId: a.customerId, alias: a.alias });
    revalidatePath(`/customers/${a.customerId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
