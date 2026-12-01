import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { BP_YEAR } from "@/lib/constants";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { PageHeader, Tag } from "@/components/server-ui";
import { TargetCreate, TargetEdit } from "@/components/admin/TargetForms";

export const dynamic = "force-dynamic";

export default async function TargetsPage() {
  await requireAdmin();
  const targets = await prisma.annualTarget.findMany({ orderBy: { year: "desc" } });
  const nextYear = Math.max(BP_YEAR, ...targets.map((t) => t.year + 1));
  return (
    <div>
      <PageHeader title="年度目標" subtitle="對照 2027 年度目標；預設 US$1,000,000 為佔位值，確認後請取消勾選" actions={<TargetCreate nextYear={nextYear} />} />
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">年度</th><th className="th text-right">目標金額</th><th className="th">狀態</th><th className="th">更新時間</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {targets.map((t) => (
              <tr key={t.id}>
                <td className="td font-medium">{t.year}{t.year === BP_YEAR && <span className="ml-1 text-xs text-slate-400">（BP）</span>}</td>
                <td className="td text-right tabular-nums">{formatCurrency(t.amount)}</td>
                <td className="td">{t.isPlaceholder ? <Tag tone="amber">佔位值，非正式數字</Tag> : <Tag tone="green">正式</Tag>}</td>
                <td className="td">{formatDateTime(t.updatedAt)}</td>
                <td className="td"><TargetEdit year={t.year} amount={t.amount} isPlaceholder={t.isPlaceholder} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {targets.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-400">尚未設定年度目標</p>}
      </div>
    </div>
  );
}
