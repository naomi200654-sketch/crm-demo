import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/server-ui";
import ShipmentImport from "@/components/admin/ShipmentImport";
import { formatDate, formatNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ShipmentsImportPage() {
  await requireAdmin();
  const [recent, distributors, products] = await Promise.all([
    prisma.shipment.findMany({ orderBy: { shipDate: "desc" }, take: 15, select: { id: true, qty: true, shipDate: true, distributor: { select: { code: true } }, product: { select: { model: true } } } }),
    prisma.distributor.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { code: true, name: true } }),
    prisma.product.findMany({ select: { model: true }, orderBy: { model: "asc" } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader title="出貨匯入（ERP）" subtitle="拖拉 Excel／CSV 或貼上多列，先預覽檢核（可於畫面上修正或略過錯列）再確認寫入。亦可下載含範例的 Excel 範本。" />
      <section className="card space-y-3 p-4">
        <p className="text-sm text-slate-600">欄位：<code className="rounded bg-slate-100 px-1">distributorCode, model, qty, shipDate</code>。數量可為負數（退貨）。另可下載 <a className="text-brand-700 hover:underline" href="/admin/shipments/template?format=csv">CSV 範本</a>。</p>
        <ShipmentImport distributors={distributors} models={products.map((p) => p.model)} />
      </section>
      <section className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">最近 15 筆出貨</h2></div>
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">出貨日</th><th className="th">代理商</th><th className="th">型號</th><th className="th text-right">數量</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{recent.map((r) => <tr key={r.id}><td className="td">{formatDate(r.shipDate)}</td><td className="td">{r.distributor.code}</td><td className="td">{r.product.model}</td><td className="td text-right tabular-nums">{formatNumber(r.qty)}</td></tr>)}</tbody></table>
      </section>
    </div>
  );
}
