import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { isHead, seesAll } from "@/lib/scope";
import { prisma } from "@/lib/prisma";
import { expireSpos, listPriceBooks, listSpos } from "@/lib/pricing/admin";
import { PageHeader, Empty } from "@/components/server-ui";
import { formatAsp, formatDate, formatNumber } from "@/lib/format";
import { ActionButton, FormModal } from "@/components/ui";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { activatePriceBookAction, approveSpoAction, createPriceBookAction, createSpoAction, rejectSpoAction, submitSpoAction, upsertEntryAction } from "@/app/actions/pricing";

export const dynamic = "force-dynamic";
const ST: Record<string, [string, string]> = {
  DRAFT: ["草稿", "bg-slate-100 text-slate-700"], PENDING: ["待處長核准", "bg-amber-100 text-amber-800"], APPROVED: ["已核准", "bg-green-100 text-green-800"],
  REJECTED: ["已駁回", "bg-red-100 text-red-700"], EXPIRED: ["已失效", "bg-slate-200 text-slate-600"],
};
const PBST: Record<string, string> = { CURRENT: "現行", HISTORICAL: "歷史", DRAFT: "草稿（未啟用）" };

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ pb?: string }> }) {
  const s = await requireSession();
  if (!seesAll(s)) redirect("/dashboard");
  const sp = await searchParams;
  await expireSpos();
  const [books, spos, dists, products, custs] = await Promise.all([
    listPriceBooks(), listSpos(s),
    prisma.distributor.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    prisma.product.findMany({ where: { isActive: true }, orderBy: { model: "asc" }, select: { id: true, model: true } }), // 停用／先不放的料號不出現在 SPO 料號選單
    prisma.customer.findMany({ where: { distributorId: { not: null } }, orderBy: { name: "asc" }, take: 1000, select: { id: true, name: true, distributor: { select: { code: true } } } }),
  ]);
  const sel = books.find((b) => b.id === sp.pb) ?? books.find((b) => b.status === "CURRENT") ?? books[0];
  const entries = sel ? await prisma.priceBookEntry.findMany({ where: { priceBookId: sel.id }, orderBy: { product: { model: "asc" } }, select: { distyCost: true, priceLt1k: true, price1to10k: true, price11to30k: true, product: { select: { model: true } } } }) : [];
  const head = isHead(s);
  const n = (v: number | null) => (v === null ? "—" : formatAsp(v));
  return (
    <div className="space-y-6">
      <PageHeader title="價格書與特價（SPO）" subtitle="代理商進貨價 = 已核准且有效的 SPO，否則為當期 Price Book 的 Disty Cost；<1Ku／1–10Ku／11–30Ku 為對終端參考價（內部報價用，代理商看不到）" />
      <section className="card overflow-x-auto">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">Price Book 版本</h2>
          <FormModal trigger="新增版本" title="新增 Price Book 版本（草稿）" action={createPriceBookAction} submitLabel="建立">
            <input name="name" required maxLength={80} className="input" placeholder="名稱，例：2026 H1 Price Book (External)" />
            <label className="block text-xs text-slate-500">生效日<input name="effectiveDate" type="date" required className="input" /></label>
            <input name="sourceFile" maxLength={160} className="input" placeholder="來源檔（可空）" />
            <input name="note" maxLength={300} className="input" placeholder="備註（可空）" />
          </FormModal>
        </div>
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">名稱</th><th className="th">生效日</th><th className="th">狀態</th><th className="th text-right">料號數</th><th className="th">來源檔</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{books.map((b) => (
            <tr key={b.id} className={b.id === sel?.id ? "bg-brand-50/40" : ""}>
              <td className="td font-medium"><a className="text-brand-700 hover:underline" href={`/pricing?pb=${b.id}`}>{b.name}</a><div className="text-xs text-slate-500">{b.note}</div></td>
              <td className="td">{formatDate(b.effectiveDate)}</td><td className="td">{PBST[b.status] ?? b.status}</td>
              <td className="td text-right tabular-nums">{b._count.entries}</td><td className="td text-xs text-slate-500">{b.sourceFile ?? "—"}</td>
              <td className="td">{head && b.status === "DRAFT" && <ActionButton className="btn-secondary" confirmText="啟用後會成為現行版本並影響所有代理商下單價，確定？" action={activatePriceBookAction.bind(null, b.id)}>啟用</ActionButton>}</td>
            </tr>))}</tbody></table>
        {books.length === 0 && <Empty>尚無價格書（請執行 npm run load:pricebook）</Empty>}
      </section>
      {sel && (
        <section className="card overflow-x-auto">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="card-title">{sel.name} 價格（{entries.length}）</h2>
            <FormModal trigger="新增／修改料號價格" title={`編輯 ${sel.name}`} action={upsertEntryAction}>
              <input type="hidden" name="priceBookId" value={sel.id} />
              <SearchSelect name="productId" required placeholder="搜尋料號" options={products.map((p) => ({ value: p.id, label: p.model }))} />
              <div className="grid grid-cols-2 gap-2">
                <input name="distyCost" required type="number" step="any" min="0" className="input" placeholder="Disty Cost" />
                <input name="priceLt1k" type="number" step="any" min="0" className="input" placeholder="<1Ku" />
                <input name="price1to10k" type="number" step="any" min="0" className="input" placeholder="1–10Ku" />
                <input name="price11to30k" type="number" step="any" min="0" className="input" placeholder="11–30Ku" />
              </div>
            </FormModal>
          </div>
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">料號</th><th className="th text-right">Disty Cost</th><th className="th text-right">&lt;1Ku</th><th className="th text-right">1–10Ku</th><th className="th text-right">11–30Ku</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{entries.map((e) => <tr key={e.product.model}><td className="td font-medium">{e.product.model}</td><td className="td text-right tabular-nums">{formatAsp(e.distyCost)}</td><td className="td text-right tabular-nums">{n(e.priceLt1k)}</td><td className="td text-right tabular-nums">{n(e.price1to10k)}</td><td className="td text-right tabular-nums">{n(e.price11to30k)}</td></tr>)}</tbody></table>
        </section>
      )}
      <section className="card overflow-x-auto">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">SPO 特價（{spos.length}）</h2>
          <FormModal trigger="新增特價（草稿）" title="新增 SPO 特價" action={createSpoAction} wide>
            <SearchSelect name="distributorId" required placeholder="搜尋代理商" options={dists.map((d) => ({ value: d.id, label: d.name, sublabel: d.code, searchText: `${d.name} ${d.code}` }))} />
            <SearchSelect name="productId" required placeholder="搜尋料號" options={products.map((p) => ({ value: p.id, label: p.model }))} />
            <SearchSelect name="customerId" allowEmpty emptyLabel="通用（不指定終端客戶）" placeholder="搜尋終端客戶（可空）" options={custs.map((c) => ({ value: c.id, label: c.name, sublabel: c.distributor?.code, searchText: `${c.name} ${c.distributor?.code ?? ""}` }))} />
            <input name="projectName" maxLength={120} className="input" placeholder="專案名稱（可空）" />
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-slate-500">單價 USD<input name="unitPrice" required type="number" step="any" min="0" className="input" /></label>
              <label className="text-xs text-slate-500">生效日<input name="validFrom" required type="date" className="input" /></label>
              <label className="text-xs text-slate-500">到期日（可空）<input name="validTo" type="date" className="input" /></label>
              <label className="text-xs text-slate-500">單次最小量<input name="minQty" type="number" min="0" className="input" /></label>
              <label className="text-xs text-slate-500">單次最大量<input name="maxQty" type="number" min="0" className="input" /></label>
              <label className="text-xs text-slate-500">核准總量<input name="approvedQty" type="number" min="0" className="input" /></label>
            </div>
            <textarea name="note" maxLength={500} rows={2} className="input" placeholder="備註" />
          </FormModal>
        </div>
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">代理商</th><th className="th">料號</th><th className="th">客戶／專案</th><th className="th text-right">特價</th><th className="th">效期</th><th className="th text-right">數量</th><th className="th">狀態</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">{spos.map((x) => (
            <tr key={x.id}>
              <td className="td">{x.distributor.name}</td><td className="td font-medium">{x.product.model}</td>
              <td className="td text-xs">{x.customer?.name ?? "通用"}{x.projectName && <div className="text-slate-500">{x.projectName}</div>}</td>
              <td className="td text-right tabular-nums">{formatAsp(x.newCost)}</td>
              <td className="td text-xs">{formatDate(x.validFrom)} – {x.validTo ? formatDate(x.validTo) : "不限"}</td>
              <td className="td text-right text-xs tabular-nums">{x.approvedQty === null ? "不限" : `${formatNumber(x.usedQty)} / ${formatNumber(x.approvedQty)}`}{(x.minQty !== null || x.maxQty !== null) && <div className="text-slate-500">單次 {x.minQty ?? 0}–{x.maxQty ?? "∞"}</div>}</td>
              <td className="td"><span className={`badge ${ST[x.status]?.[1] ?? ""}`}>{ST[x.status]?.[0] ?? x.status}</span>{x.rejectReason && <div className="text-xs text-red-600">{x.rejectReason}</div>}<div className="text-xs text-slate-500">{x.approvedBy ? `${x.approvedBy.name} ${formatDate(x.approvedAt)}` : x.requestedBy?.name}</div></td>
              <td className="td space-x-1 whitespace-nowrap">
                {x.status === "DRAFT" && <ActionButton className="btn-secondary" action={submitSpoAction.bind(null, x.id)}>送審</ActionButton>}
                {x.status === "PENDING" && head && <>
                  <ActionButton className="btn-primary" action={approveSpoAction.bind(null, x.id)}>核准</ActionButton>
                  <FormModal trigger="駁回" title="駁回特價" action={rejectSpoAction.bind(null, x.id)} submitLabel="確認駁回"><textarea name="reason" required maxLength={300} rows={3} className="input" placeholder="駁回原因（必填）" /></FormModal>
                </>}
                {x.status === "PENDING" && !head && <span className="text-xs text-slate-500">等待處長</span>}
              </td>
            </tr>))}</tbody></table>
        {spos.length === 0 && <Empty>尚無特價</Empty>}
      </section>
    </div>
  );
}
