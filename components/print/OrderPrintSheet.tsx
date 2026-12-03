import { calcLineTotal, formatAsp, formatCurrency, formatDateTime, formatNumber } from "@/lib/format";

type Line = { id: string; lineNo: number; subNumber: string | null; qty: number; unitPrice: number; quoteNo?: string | null; customer: { name: string; nameZh: string | null } | null; product: { model: string; description?: string | null } };
export type PrintOrder = {
  number: string; statusLabel: string; orderDate: Date; total: number;
  distributorName: string; submittedBy: string; distApprovedBy: string | null; distApprovedAt: Date | null;
  reviewedBy?: string | null; reviewedAt?: Date | null; lines: Line[];
};

/** 訂單列印版面（代理商與內部共用；showQuote 只在內部為 true） */
export default function OrderPrintSheet({ o, showQuote = false }: { o: PrintOrder; showQuote?: boolean }) {
  return (
    <div className="mx-auto max-w-4xl bg-white p-8 text-sm text-slate-800 print:p-0">
      <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
        <div>
          <h1 className="text-xl font-bold">代理商訂單 Purchase Order</h1>
          <div className="mt-1 text-slate-600">{o.distributorName}</div>
        </div>
        <div className="text-right">
          <div className="text-lg font-semibold tabular-nums">{o.number}</div>
          <div className="text-xs text-slate-500">下單時間 {formatDateTime(o.orderDate)}（台北時間）</div>
          <div className="text-xs">狀態：{o.statusLabel}</div>
        </div>
      </div>
      <table className="mt-4 w-full border-collapse text-xs">
        <thead><tr className="border-b border-slate-400 text-left">
          <th className="py-1.5 pr-2">子單號</th><th className="py-1.5 pr-2">終端客戶</th><th className="py-1.5 pr-2">料號</th>
          <th className="py-1.5 pr-2 text-right">數量</th><th className="py-1.5 pr-2 text-right">單價（US$）</th><th className="py-1.5 pr-2 text-right">小計（US$）</th>
          {showQuote && <th className="py-1.5">報價單號</th>}
        </tr></thead>
        <tbody>{o.lines.map((l) => (
          <tr key={l.id} className="border-b border-slate-200">
            <td className="py-1.5 pr-2 tabular-nums">{l.subNumber ?? `${o.number}-${String(l.lineNo).padStart(4, "0")}`}</td>
            <td className="py-1.5 pr-2">{l.customer ? (l.customer.nameZh ? `${l.customer.name}（${l.customer.nameZh}）` : l.customer.name) : "—"}</td>
            <td className="py-1.5 pr-2 font-medium">{l.product.model}</td>
            <td className="py-1.5 pr-2 text-right tabular-nums">{formatNumber(l.qty)}</td>
            <td className="py-1.5 pr-2 text-right tabular-nums">{formatAsp(l.unitPrice)}</td>
            <td className="py-1.5 pr-2 text-right tabular-nums">{formatCurrency(calcLineTotal(l.unitPrice, l.qty))}</td>
            {showQuote && <td className="py-1.5 tabular-nums">{l.quoteNo ?? "—"}</td>}
          </tr>))}</tbody>
        <tfoot><tr><td colSpan={5} className="py-2 text-right font-semibold">合計</td><td className="py-2 pr-2 text-right font-bold tabular-nums">{formatCurrency(o.total)}</td>{showQuote && <td />}</tr></tfoot>
      </table>
      <div className="mt-10 grid grid-cols-3 gap-6 text-xs">
        <div><div className="h-12 border-b border-slate-500" /><div className="mt-1">下單人：{o.submittedBy}</div></div>
        <div><div className="h-12 border-b border-slate-500" /><div className="mt-1">代理商主管核准：{o.distApprovedBy ?? "—"}{o.distApprovedAt ? `（${formatDateTime(o.distApprovedAt)}）` : ""}</div></div>
        <div><div className="h-12 border-b border-slate-500" /><div className="mt-1">原廠確認：{o.reviewedBy ?? "—"}{o.reviewedAt ? `（${formatDateTime(o.reviewedAt)}）` : ""}</div></div>
      </div>
      <p className="mt-6 text-[10px] text-slate-400">本單由代理商入口產生；金額幣別一律 USD，單價為兩位小數。</p>
    </div>
  );
}
