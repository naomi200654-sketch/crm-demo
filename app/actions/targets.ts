"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { assertRole } from "@/lib/scope";
import { fail, parseForm, zNum } from "@/lib/form";
import type { ActionResult } from "@/components/ui";

const schema = z.object({
  year: z.coerce.number({ error: "年度必須是數字" }).int().min(2020, "年度不正確").max(2100, "年度不正確"),
  amount: zNum("目標金額", 0, 1e12),
  isPlaceholder: z.string().optional(),
});

export async function saveTarget(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertRole(s, "ADMIN");
    const v = parseForm(schema, fd);
    const old = await prisma.annualTarget.findUnique({ where: { year: v.year } });
    const t = await prisma.annualTarget.upsert({
      where: { year: v.year },
      create: { year: v.year, amount: v.amount, isPlaceholder: v.isPlaceholder === "on", updatedById: s.userId },
      update: { amount: v.amount, isPlaceholder: v.isPlaceholder === "on", updatedById: s.userId },
    });
    await logAudit(s.userId, old ? "UPDATE" : "CREATE", "AnnualTarget", t.id, { year: v.year, amount: v.amount, isPlaceholder: t.isPlaceholder, from: old ? { amount: old.amount, isPlaceholder: old.isPlaceholder } : null });
    revalidatePath("/admin/targets");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
