"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { assertRole } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { fail, parseForm, zNum, zReq, zUrlOpt } from "@/lib/form";
import type { ActionResult } from "@/components/ui";

const schema = z.object({
  model: zReq("產品型號", 40).regex(/^[A-Za-z0-9][A-Za-z0-9\-_. ]*$/, "型號僅限英數與 - _ ."),
  family: zReq("產品系列", 40),
  specLink: zUrlOpt,
  floorPrice: zNum("底價", 0, 100000),
  asp: zNum("ASP", 0, 100000),
});

export async function createProduct(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertRole(s, "ADMIN");
    const v = parseForm(schema, fd);
    if (await prisma.product.findUnique({ where: { model: v.model } })) throw new Error("產品型號已存在");
    const p = await prisma.product.create({ data: v });
    await logAudit(s.userId, "CREATE", "Product", p.id, { model: v.model });
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function updateProduct(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertRole(s, "ADMIN");
    const v = parseForm(schema, fd);
    const dup = await prisma.product.findUnique({ where: { model: v.model } });
    if (dup && dup.id !== id) throw new Error("產品型號已存在");
    const old = await prisma.product.findUnique({ where: { id } });
    if (!old) throw new Error("找不到產品");
    await prisma.product.update({ where: { id }, data: { ...v, isActive: fd.get("isActive") === "on" } });
    await logAudit(s.userId, "UPDATE", "Product", id, { before: { floorPrice: old.floorPrice, asp: old.asp }, after: { floorPrice: v.floorPrice, asp: v.asp } });
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** 已被商機/報價/庫存等引用者不可刪除，改為停用 */
export async function deleteProduct(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertRole(s, "ADMIN");
    const p = await prisma.product.findUnique({
      where: { id },
      include: { _count: { select: { opportunities: true, quoteOrders: true, openings: true, posSales: true, shipments: true } } },
    });
    if (!p) throw new Error("找不到產品");
    const used = Object.values(p._count).reduce((a, b) => a + b, 0);
    if (used > 0) {
      await prisma.product.update({ where: { id }, data: { isActive: false } });
      await logAudit(s.userId, "UPDATE", "Product", id, { isActive: false, reason: "已被引用，改為停用" });
      revalidatePath("/products");
      return { ok: true, message: "此產品已被引用，已改為停用" };
    }
    await prisma.product.delete({ where: { id } });
    await logAudit(s.userId, "DELETE", "Product", id, { model: p.model });
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
