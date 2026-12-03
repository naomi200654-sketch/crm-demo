import Link from "next/link";
import { requirePartner } from "@/lib/partner/tenant";
import { listOrders, myPartnerRole } from "@/lib/partner/orders";
import { ORDER_LABEL } from "@/lib/partner/order-labels";
import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";
const usd = (n: number) => `US$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function Orders({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const [rows, role] = await Promise.all([listOrders(p), myPartnerRole(p)]);
  const waiting = rows.filter((o) => o.status === "DIST_REVIEW").length;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">下單</h1>
        <Link href={`/partner/${code}/orders/new`} className="btn-primary">新增訂單</Link>
      </div>
      {role === "APPROVER" && waiting > 0 && <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">有 {waiting} 張訂單等待您（主管）核准，請點單號進入核准。</p>}
      <p className="text-xs text-slate-500">流程：下單人員送出 → 貴公司主管核准 → 原廠業務審核確認 → 出貨。您的帳號角色：{role === "APPROVER" ? "主管（可核准）" : "下單人員"}</p>
      <section className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">我的訂單（{rows.length}）</h2></div>
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">訂單編號</th><th className="th">日期</th><th className="th">終端客戶</th><th className="th text-right">品項數</th><th className="th text-right">合計（USD）</th><th className="th">狀態</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((o) => (
              <tr key={o.id}>
                <td className="td font-medium"><Link className="text-brand-700 hover:underline" href={`/partner/${code}/orders/${o.id}`}>{o.number}</Link></td>
                <td className="td">{formatDateTime(o.orderDate)}</td><td className="td">{(() => { const n = [...new Set(o.lines.map((l) => l.customer?.name).filter(Boolean))]; return n.length === 0 ? (o.customer?.name ?? "—") : n.length === 1 ? n[0] : `${n[0]} 等 ${n.length} 家`; })()}</td>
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
