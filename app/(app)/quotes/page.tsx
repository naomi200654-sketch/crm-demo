import Link from "next/link";
import { redirect } from "next/navigation";
import clsx from "clsx";
import { prisma } from "@/lib/prisma";
import { orderScope } from "@/lib/internal/orders";
import { getRegionFilter, requireSession } from "@/lib/session";
import { isHead, scope } from "@/lib/scope";
import { PageHeader, Tag, Empty } from "@/components/server-ui";
import { FilterBar, FilterSearch, FilterSelect, Pagination } from "@/components/list-ui";
import { pageOf, sp1, withParams, type SP } from "@/lib/query";
import { DOC_TYPE_LABEL, ORDER_STATUS_LABEL, QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE, docStatusLabel } from "@/lib/constants";
import { formatCurrency, formatDate, formatNumber, formatAsp, calcLineTotal } from "@/lib/format";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function QuotesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  if (sp1(sp, "new") === "1") redirect("/quotes/new");
  const region = await getRegionFilter(s);
  const t = sp1(sp, "type");
  const type = t === "QUOTE" || t === "ORDER" ? t : "";
  const status = sp1(sp, "status"), q = sp1(sp, "q");
  const and: Prisma.QuoteOrderWhereInput[] = [scope.quoteOrder(s, region)];
  if (type) and.push({ type });
  if (status) and.push({ status });
  if (q) and.push({ OR: [{ number: { contains: q } }, { customer: { name: { contains: q } } }, { customer: { nameZh: { contains: q } } }, { product: { model: { contains: q } } }] });
  const where: Prisma.QuoteOrderWhereInput = { AND: and };
  const { page, skip, take } = pageOf(sp);
  const [rows, total, pendingApproval] = await Promise.all([
    prisma.quoteOrder.findMany({
      where, skip, take, orderBy: { createdAt: "desc" },
      select: {
        id: true, number: true, type: true, status: true, qty: true, price: true, date: true,
        customer: { select: { name: true } }, product: { select: { model: true } }, owner: { select: { name: true } },
      },
    }),
    prisma.quoteOrder.count({ where }),
    isHead(s) ? prisma.quoteOrder.count({ where: { AND: [scope.quoteOrder(s, region), { status: "PENDING_APPROVAL" }] } }) : Promise.resolve(0),
  ]);
  // 12/03 會議：代理商入口的訂單（含已核准）不在本列表，於此提示並連到「代理商訂單審核／查詢」
  const [distOrders, distLatest] = await Promise.all([
    prisma.distributorOrder.count({ where: { AND: [orderScope(s), { status: { in: ["CONFIRMED", "SHIPPED"] } }] } }),
    prisma.distributorOrder.findFirst({ where: { AND: [orderScope(s), { status: { in: ["CONFIRMED", "SHIPPED"] } }] }, orderBy: { orderDate: "desc" }, select: { number: true, poNumber: true, orderDate: true } }),
  ]);
  const statusLabels = type === "ORDER" ? ORDER_STATUS_LABEL : type === "QUOTE" ? QUOTE_STATUS_LABEL : { ...ORDER_STATUS_LABEL, ...QUOTE_STATUS_LABEL, SHIPPED: "已出貨" };
  return (
    <div>
      <PageHeader
        title="報價與訂單"
        subtitle={s.role === "REP" ? "僅顯示您負責的報價與訂單" : undefined}
        actions={<><Link href="/quotes/new" className="btn-primary">＋ 新增報價</Link><Link href="/quotes/new?type=order" className="btn-secondary">＋ 新增訂單</Link></>}
      />
      {distOrders > 0 && (
        <Link href="/distributor-orders?status=CONFIRMED" data-testid="dist-orders-hint" className="mb-3 block rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 hover:bg-sky-100">
          代理商入口下的訂單另列在「代理商訂單審核／查詢」：已確認／已出貨 {distOrders} 張{distLatest ? `，最新 ${distLatest.number}${distLatest.poNumber ? `（PO ${distLatest.poNumber}）` : ""}・${formatDate(distLatest.orderDate)}` : ""} →
        </Link>
      )}
      {sp1(sp, "created") && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">已一次建立 {sp1(sp, "created")} 筆。</p>}
      {pendingApproval > 0 && (
        <Link href="/quotes?status=PENDING_APPROVAL" className="mb-3 block rounded-lg bg-purple-50 px-3 py-2 text-sm text-purple-800 hover:bg-purple-100">有 {pendingApproval} 筆特價報價待處長核准 →</Link>
      )}
      <div className="mb-3 inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-sm">
        {[["", "全部"], ["QUOTE", "報價"], ["ORDER", "訂單"]].map(([v, l]) => (
          <Link key={v} href={withParams("/quotes", sp, { type: v || undefined, status: undefined, page: undefined })} className={clsx("rounded-md px-3 py-1", type === v ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100")}>{l}</Link>
        ))}
      </div>
      <FilterBar reset={withParams("/quotes", {}, { type: type || undefined })} extraHidden={{ type }}>
        <FilterSearch value={q} placeholder="單號、客戶、型號" />
        <FilterSelect name="status" label="狀態" value={status} options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))} />
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr><th className="th">單號</th><th className="th">類型</th><th className="th">客戶</th><th className="th">型號</th><th className="th text-right">數量</th><th className="th text-right">單價</th><th className="th text-right">金額</th><th className="th">狀態</th><th className="th">日期</th><th className="th">業務</th><th className="th"></th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="td"><Link href={`/quotes/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.number}</Link></td>
                <td className="td">{DOC_TYPE_LABEL[r.type]}</td>
                <td className="td">{r.customer.name}</td>
                <td className="td">{r.product.model}</td>
                <td className="td text-right tabular-nums">{formatNumber(r.qty)}</td>
                <td className="td text-right tabular-nums">{formatAsp(r.price)}</td>
                <td className="td text-right tabular-nums">{formatCurrency(calcLineTotal(r.price, r.qty))}</td>
                <td className="td"><Tag tone={QUOTE_STATUS_TONE[r.status]}>{docStatusLabel(r.type, r.status)}</Tag></td>
                <td className="td">{formatDate(r.date)}</td>
                <td className="td">{r.owner.name}</td>
                <td className="td"><Link href={`/quotes/new${r.type === "ORDER" ? "?type=order&copy=" : "?copy="}${r.id}`} className="btn-ghost btn-sm">複製開新單</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>沒有符合條件的報價/訂單</Empty>}
      </div>
      <Pagination base="/quotes" sp={sp} page={page} total={total} />
    </div>
  );
}
