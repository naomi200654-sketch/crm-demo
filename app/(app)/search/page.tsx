import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getRegionFilter, requireSession } from "@/lib/session";
import { scope } from "@/lib/scope";
import { MIN_SEARCH_LEN, sp1, type SP } from "@/lib/query";
import { calcLineTotal, formatDate, formatCurrency } from "@/lib/format";
import { docStatusLabel } from "@/lib/constants";
import { PageHeader, Empty } from "@/components/server-ui";

export const dynamic = "force-dynamic";
const N = 8;

function Group({ title, total, children }: { title: string; total: number; children: React.ReactNode }) {
  if (!total) return null;
  return (
    <div className="card mb-4">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2"><h2 className="card-title">{title}</h2><span className="text-xs text-slate-500">共 {total} 筆{total > N ? `（顯示前 ${N} 筆）` : ""}</span></div>
      <ul className="divide-y divide-slate-100">{children}</ul>
    </div>
  );
}
const L = ({ href, children, sub }: { href: string; children: React.ReactNode; sub?: React.ReactNode }) => (
  <li><Link href={href} className="flex items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-slate-50"><span className="font-medium text-brand-700">{children}</span><span className="truncate text-xs text-slate-500">{sub}</span></Link></li>
);

export default async function SearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const f = await getRegionFilter(s);
  const q = sp1(sp, "q").slice(0, 100);
  return (
    <div>
      <PageHeader title="搜尋" subtitle="客戶、商機、報價/訂單、拜訪、代理商、產品（僅限您有權限的資料）" />
      <form className="card mb-4 flex gap-2 p-3"><input name="q" defaultValue={q} className="input" placeholder="輸入關鍵字…" autoFocus /><button className="btn-primary">搜尋</button></form>
      {!q ? <Empty>請輸入關鍵字</Empty> : [...q].length < MIN_SEARCH_LEN ? <Empty>關鍵字至少需 {MIN_SEARCH_LEN} 個字</Empty> : <Results s={s} f={f} q={q} />}
    </div>
  );
}

async function Results({ s, f, q }: { s: Awaited<ReturnType<typeof requireSession>>; f: Awaited<ReturnType<typeof getRegionFilter>>; q: string }) {
  const c = { contains: q };
  const wCust = { AND: [scope.customer(s, f), { OR: [{ name: c }, { nameZh: c }, { contact: c }] }] };
  const wOpp = { AND: [scope.opportunity(s, f), { OR: [{ customer: { name: c } }, { customer: { nameZh: c } }, { product: { model: c } }, { nextStep: c }, { application: c }] }] };
  const wQo = { AND: [scope.quoteOrder(s, f), { OR: [{ number: c }, { customer: { name: c } }, { product: { model: c } }] }] };
  const wVis = { AND: [scope.visit(s, f), { OR: [{ summary: c }, { decision: c }, { followUp: c }, { customer: { name: c } }] }] };
  const wDist = { AND: [scope.distributor(s, f), { OR: [{ name: c }, { code: c }] }] };
  const wProd = { OR: [{ model: c }, { family: c }] };
  const [cT, cR, oT, oR, qT, qR, vT, vR, dT, dR, pT, pR] = await Promise.all([
    prisma.customer.count({ where: wCust }),
    prisma.customer.findMany({ where: wCust, take: N, orderBy: { name: "asc" }, select: { id: true, name: true, nameZh: true, region: true } }),
    prisma.opportunity.count({ where: wOpp }),
    prisma.opportunity.findMany({ where: wOpp, take: N, orderBy: { updatedAt: "desc" }, select: { id: true, closeMonth: true, customer: { select: { name: true } }, product: { select: { model: true } }, stage: { select: { name: true } } } }),
    prisma.quoteOrder.count({ where: wQo }),
    prisma.quoteOrder.findMany({ where: wQo, take: N, orderBy: { date: "desc" }, select: { id: true, number: true, type: true, status: true, qty: true, price: true, customer: { select: { name: true } }, product: { select: { model: true } } } }),
    prisma.visit.count({ where: wVis }),
    prisma.visit.findMany({ where: wVis, take: N, orderBy: { date: "desc" }, select: { customerId: true, id: true, date: true, summary: true, customer: { select: { name: true } } } }),
    prisma.distributor.count({ where: wDist }),
    prisma.distributor.findMany({ where: wDist, take: N, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    prisma.product.count({ where: wProd }),
    prisma.product.findMany({ where: wProd, take: N, orderBy: { model: "asc" }, select: { id: true, model: true, family: true } }),
  ]);
  const none = !(cT || oT || qT || vT || dT || pT);
  return (
    <>
      {none && <Empty>找不到符合「{q}」的資料</Empty>}
      <Group title="客戶" total={cT}>{cR.map((x) => <L key={x.id} href={`/customers/${x.id}`} sub={x.region}>{x.name}{x.nameZh ? `｜${x.nameZh}` : ""}</L>)}</Group>
      <Group title="商機" total={oT}>{oR.map((x) => <L key={x.id} href={`/opportunities/${x.id}`} sub={`${x.stage.name}・${x.closeMonth}`}>{x.customer.name}・{x.product.model}</L>)}</Group>
      <Group title="報價/訂單" total={qT}>{qR.map((x) => <L key={x.id} href={`/quotes/${x.id}`} sub={`${docStatusLabel(x.type, x.status)}・${formatCurrency(calcLineTotal(x.price, x.qty))}`}>{x.number}・{x.customer.name}・{x.product.model}</L>)}</Group>
      <Group title="拜訪/待辦" total={vT}>{vR.map((x) => <L key={x.id} href={`/visits?customerId=${x.customerId}`} sub={formatDate(x.date)}>{x.customer.name}：{x.summary.slice(0, 40)}</L>)}</Group>
      <Group title="代理商" total={dT}>{dR.map((x) => <L key={x.id} href={`/distributors/${x.id}`} sub={x.code}>{x.name}</L>)}</Group>
      <Group title="產品" total={pT}>{pR.map((x) => <L key={x.id} href="/products" sub={x.family}>{x.model}</L>)}</Group>
    </>
  );
}
