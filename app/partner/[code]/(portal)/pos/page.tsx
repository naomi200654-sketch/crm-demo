import { requirePartner } from "@/lib/partner/tenant";
import { prisma } from "@/lib/prisma";
import { listOwnCustomers, listPos } from "@/lib/partner/pos";
import { listCatalog } from "@/lib/partner/opening";
import { PosSingleForm, PosUploadForm } from "@/components/partner/forms";
import { safeColor } from "@/lib/partner/brand";
import { formatDate, formatNumber } from "@/lib/format";
import { addPosAction, importPosRecordsAction, parsePartnerTabularAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PosPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const accent = safeColor(p.distributor.brandColor);
  const [customers, products, rows, dist] = await Promise.all([listOwnCustomers(p), listCatalog(), listPos(p, 100), prisma.distributor.findUniqueOrThrow({ where: { id: p.distributorId }, select: { code: true } })]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">POS 回填</h1>
      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="card-title">檔案上傳（Excel / CSV）</h2>
          <a className="btn-secondary" href={`/partner/${code}/pos/template`}>下載 Excel 範本（.xlsx）</a></div>
        <PosUploadForm
          distributorCode={dist.code}
          customers={customers}
          products={products}
          templateHref={`/partner/${code}/pos/template`}
          accent={accent}
          parseFileAction={parsePartnerTabularAction.bind(null, code)}
          importRecords={importPosRecordsAction.bind(null, code)}
        />
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="card-title">單筆輸入</h2>
        {customers.length === 0 ? <p className="text-sm text-slate-500">尚無已核准的客戶。請先到「客戶報備」送出並等待核准。</p>
          : <PosSingleForm action={addPosAction.bind(null, code)} customers={customers} products={products} accent={accent} />}
      </section>
      <section className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">最近 POS 明細（最多 100 筆）</h2></div>
        <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">銷售日期</th><th className="th">客戶</th><th className="th">產品型號</th><th className="th text-right">數量</th><th className="th">來源</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map((r) => <tr key={r.id}><td className="td">{formatDate(r.saleDate)}</td><td className="td">{r.customer?.name ?? "—"}</td><td className="td">{r.product.model}</td><td className="td text-right tabular-nums">{formatNumber(r.qty)}</td><td className="td text-xs text-slate-500">{r.source === "UPLOAD" ? "檔案" : r.source === "MANUAL" ? "單筆" : "內部"}</td></tr>)}</tbody></table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">尚無 POS 資料</p>}
      </section>
    </div>
  );
}
