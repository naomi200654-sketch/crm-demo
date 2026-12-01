import Link from "next/link";
import { requirePartner } from "@/lib/partner/tenant";
import { listOrders } from "@/lib/partner/orders";
import { safeColor } from "@/lib/partner/brand";
import { ORDER_LABEL } from "@/lib/partner/order-labels";
import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";
const usd = (n: number) => `US$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function Orders({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const rows = await listOrders(p);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">下單</h1>
        <Link href={`/partner/${code}/orders/new`} className="btn-primary" style={{ backgroundColor: safeColor(p.distributor.brandColor) }}>新增訂單</Link>
      </div>
      <section className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">我的訂單（{rows.length}）</h2></div>
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">訂單編號</th><th className="th">日期</th><th className="th">終端客戶</th><th className="th text-right">品項數</th><th className="th text-right">合計（USD）</th><th className="th">狀態</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((o) => (
              <tr key={o.id}>
                <td className="td font-medium"><Link className="text-brand-700 hover:underline" href={`/partner/${code}/orders/${o.id}`}>{o.number}</Link></td>
                <td className="td">{formatDateTime(o.orderDate)}</td><td className="td">{o.customer?.name ?? "—"}</td>
                <td className="td text-right tabular-nums">{formatNumber(o.lines.length)}</td><td className="td text-right tabular-nums">{formatCurrency(o.total)}</td>
                <td className="td"><span className={`badge ${ORDER_LABEL[o.status]?.[1] ?? ""}`}>{ORDER_LABEL[o.status]?.[0] ?? o.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">尚無訂單</p>}
      </section>
    </div>
  );
}
