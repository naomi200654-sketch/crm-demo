"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { assertCanDelete, assertOwned, PermissionError, scope, seesAll } from "@/lib/scope";
import { fail, parseForm, zId, zOpt, zReq, zDate } from "@/lib/form";
import { parseDateInput } from "@/lib/format";
import type { ActionResult } from "@/components/ui";

const schema = z.object({
  id: z.string().max(40).optional(),
  customerId: zId("客戶"),
  date: zDate("拜訪日期"),
  kind: z.enum(["VISIT", "PHONE", "VIDEO", "EMAIL", "EXPO"], { error: "方式不正確" }),
  summary: zReq("內容摘要", 1000),
  decision: zOpt("決議", 1000),
  followUp: zOpt("待辦事項", 500),
  due: z.string().optional().transform((v) => v || null).refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "到期日格式不正確"),
  ownerId: z.string().max(40).optional(),
  done: z.string().optional(),
});

export async function saveVisit(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const v = parseForm(schema, fd);
    const date = parseDateInput(v.date)!;
    const due = parseDateInput(v.due);
    if (due && due < date) throw new Error("到期日不可早於拜訪日期");
    const customer = await prisma.customer.findFirst({ where: { id: v.customerId, ...scope.customer(s) }, select: { id: true, ownerId: true } });
    if (!customer) throw new PermissionError("找不到客戶或無權存取");
    const done = v.done === "on";

    let ownerId: string;
    if (!seesAll(s)) ownerId = s.userId;
    else if (v.ownerId) {
      const u = await prisma.user.findFirst({ where: { id: v.ownerId, ...scope.user(s) }, select: { id: true } });
      if (!u) throw new Error("負責業務不正確");
      ownerId = u.id;
    } else ownerId = customer.ownerId;

    if (v.id) {
      const old = await prisma.visit.findFirst({ where: { id: v.id, ...scope.visit(s) }, select: { id: true, ownerId: true, done: true } });
      if (!old) throw new PermissionError("找不到資料或無權存取");
      assertOwned(s, old.ownerId);
      if (!seesAll(s)) ownerId = old.ownerId;
      await prisma.visit.update({
        where: { id: old.id },
        data: { customerId: customer.id, date, kind: v.kind, summary: v.summary, decision: v.decision, followUp: v.followUp, due, ownerId, done, doneAt: done ? (old.done ? undefined : new Date()) : null },
      });
      await logAudit(s.userId, "UPDATE", "Visit", old.id, { customerId: customer.id });
    } else {
      const c = await prisma.visit.create({
        data: { customerId: customer.id, date, kind: v.kind, summary: v.summary, decision: v.decision, followUp: v.followUp, due, ownerId, done, doneAt: done ? new Date() : null },
      });
      await logAudit(s.userId, "CREATE", "Visit", c.id, { customerId: customer.id });
    }
    revalidatePath("/visits");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleVisitDone(id: string, done: boolean): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const v = await prisma.visit.findFirst({ where: { id: String(id).slice(0, 40), ...scope.visit(s) }, select: { id: true, ownerId: true } });
    if (!v) throw new PermissionError("找不到資料或無權存取");
    assertOwned(s, v.ownerId);
    await prisma.visit.update({ where: { id: v.id }, data: { done: !!done, doneAt: done ? new Date() : null } });
    await logAudit(s.userId, "UPDATE", "Visit", v.id, { done: !!done });
    revalidatePath("/visits");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteVisit(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertCanDelete(s);
    const v = await prisma.visit.findFirst({ where: { id: String(id).slice(0, 40), ...scope.visit(s) }, select: { id: true, customerId: true } });
    if (!v) throw new PermissionError("找不到資料或無權存取");
    await prisma.visit.delete({ where: { id: v.id } });
    await logAudit(s.userId, "DELETE", "Visit", v.id, { customerId: v.customerId });
    revalidatePath("/visits");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
