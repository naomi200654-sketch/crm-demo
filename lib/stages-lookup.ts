import type { PrismaClient } from "@prisma/client";

/**
 * 查找 Pending 階段的 sortOrder。找不到時不猜測（不再無聲 fallback 成 2），
 * 回傳 null 讓呼叫端把「建議結案」視為無法判斷（不誤標）。
 */
export async function pendingCutoffSortOrder(prisma: Pick<PrismaClient, "pipelineStage">): Promise<number | null> {
  const s = await prisma.pipelineStage.findFirst({
    where: { OR: [{ name: "Pending" }, { name: "pending" }] },
    select: { sortOrder: true },
  });
  if (s) return s.sortOrder;
  console.warn("[crm] 找不到名稱為 Pending 的階段，建議結案篩選已停用（不會以 sortOrder=2 猜測）");
  return null;
}
