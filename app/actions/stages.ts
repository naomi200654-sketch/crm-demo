"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { assertHead } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { fail } from "@/lib/form";
import type { ActionResult } from "@/components/ui";

/** 僅處長（ADMIN 或處長主管）可調整階段機率；只改機率，不可改名稱/順序/新增刪除 */
export async function updateStageProbabilities(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    assertHead(s);
    const stages = await prisma.pipelineStage.findMany();
    const changes: { id: string; name: string; from: number; to: number }[] = [];
    for (const st of stages) {
      const raw = String(fd.get(`p_${st.id}`) ?? "").trim();
      if (raw === "") continue;
      const v = Number(raw);
      if (!Number.isInteger(v) || v < 0 || v > 100) throw new Error(`「${st.name}」機率需為 0–100 的整數`);
      if (st.isLost && v !== 0) throw new Error("失敗階段機率必須為 0%");
      if (v !== st.probability) changes.push({ id: st.id, name: st.name, from: st.probability, to: v });
    }
    if (!changes.length) return { ok: true, message: "沒有變更" };
    await prisma.$transaction(changes.map((c) => prisma.pipelineStage.update({ where: { id: c.id }, data: { probability: c.to } })));
    for (const c of changes) await logAudit(s.userId, "UPDATE", "PipelineStage", c.id, { name: c.name, probability: { from: c.from, to: c.to } });
    revalidatePath("/admin/stages");
    revalidatePath("/opportunities");
    revalidatePath("/forecast");
    revalidatePath("/dashboard");
    return { ok: true, message: `已更新 ${changes.length} 個階段` };
  } catch (e) {
    return fail(e);
  }
}
