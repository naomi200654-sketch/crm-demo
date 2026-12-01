import { prisma } from "@/lib/prisma";
import { requireHead } from "@/lib/session";
import { PageHeader } from "@/components/server-ui";
import StageProbabilityForm from "@/components/admin/StageFields";

export const dynamic = "force-dynamic";

export default async function StagesPage() {
  await requireHead(); // 處長（管理者或處長主管）
  const stages = await prisma.pipelineStage.findMany({
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true, probability: true, isLost: true, isWon: true, color: true },
  });
  return (
    <div>
      <PageHeader title="階段機率" subtitle="機率僅處長／管理者可調整；Forecast = 數量 × 單價 × 階段機率。階段名稱與順序固定。" />
      <StageProbabilityForm stages={stages} />
    </div>
  );
}
