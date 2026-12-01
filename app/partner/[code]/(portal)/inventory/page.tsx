import { requirePartner } from "@/lib/partner/tenant";
import { partnerInventory } from "@/lib/partner/inventory";
import { formatDate, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function InventoryPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const inv = await partnerInventory(p);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">庫存查詢</h1>
      <p className="text-sm text-slate-500">推算庫存 = 期初庫存 + 原廠出貨累計 − POS 銷售，截至 {formatDate(new Date(inv.cutoff.getTime() - 1))}（前一個月底）。只顯示數量。</p>
      <section className="card overflow-x-auto">
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">產品型號</th><th className="th">系列</th><th className="th text-right">期初</th><th className="th text-right">出貨累計</th><th className="th text-right">POS 累計</th><th className="th text-right">推算庫存</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {inv.rows.map((r) => (
              <tr key={r.model}><td className="td font-medium">{r.model}</td><td className="td text-slate-600">{r.family}</td>
                <td className="td text-right tabular-nums">{formatNumber(r.opening)}</td><td className="td text-right tabular-nums">{formatNumber(r.shipped)}</td><td className="td text-right tabular-nums">{formatNumber(r.pos)}</td>
                <td className={r.stock < 0 ? "td text-right font-semibold tabular-nums text-red-600" : "td text-right font-semibold tabular-nums"}>{formatNumber(r.stock)}</td></tr>
            ))}
          </tbody></table>
        {inv.rows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">尚無期初、出貨或 POS 資料</p>}
      </section>
    </div>
  );
}
