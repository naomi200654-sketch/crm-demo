import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePartner } from "@/lib/partner/tenant";
import { getOrder } from "@/lib/partner/orders";
import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber } from "@/lib/format";
import { ORDER_LABEL } from "@/lib/partner/order-labels";

export const dynamic = "force-dynamic";
const usd = (n: number) => `US$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function OrderDetail({ params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const p = await requirePartner(code);
  const o = await getOrder(p, id); // { id, distributorId } 查詢：他家訂單一律 404
  if (!o) notFound();
  return (
    <div className="space-y-4">
      <Link href={`/partner/${code}/orders`} className="text-sm text-slate-500 hover:underline">← 回訂單列表</Link>
      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-slate-800">{o.number}<span className={`badge ml-3 ${ORDER_LABEL[o.status]?.[1] ?? ""}`}>{ORDER_LABEL[o.status]?.[0] ?? o.status}</span></h1>
          <span className="text-sm text-slate-500">{formatDateTime(o.orderDate)}</span>
        </div>
        <div className="text-sm text-slate-600">終端客戶：{o.customer?.name ?? "—"}</div>
        {o.status === "REJECTED" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">駁回理由：{o.rejectReason ?? "—"}</p>}
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">料號</th><th className="th text-right">數量</th><th className="th text-right">單價（USD）</th><th className="th text-right">小計（USD）</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{o.lines.map((l) => <tr key={l.id}><td className="td font-medium">{l.product.model}<div className="text-xs text-slate-500">{l.product.description}</div></td><td className="td text-right tabular-nums">{formatNumber(l.qty)}</td><td className="td text-right tabular-nums">{formatAsp(l.unitPrice)}</td><td className="td text-right tabular-nums">{formatCurrency(calcLineTotal(l.unitPrice, l.qty))}</td></tr>)}</tbody>
          <tfoot><tr><td className="td font-semibold" colSpan={3}>合計</td><td className="td text-right text-base font-bold tabular-nums">{formatCurrency(o.total)}</td></tr></tfoot>
        </table>
      </section>
    </div>
  );
}
