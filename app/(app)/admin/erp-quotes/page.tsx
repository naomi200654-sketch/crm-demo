import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { seesAll } from "@/lib/scope";
import { PageHeader } from "@/components/server-ui";
import { ActionButton, FormModal } from "@/components/ui";
import ErpQuoteImport from "@/components/admin/ErpQuoteImport";
import { importErpQuotesAction, runPickupAction, setPickupDirAction } from "@/app/actions/erp-quotes";
import { getSetting, LAST_PICKUP_KEY, PICKUP_DIR_KEY, WATERMARK_KEY } from "@/lib/erp-quotes/service";
import { formatAsp, formatDate, formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

/** 台北時區今天 00:00（到期日當天仍可用） */
const tpToday = () => new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date())}T00:00:00+08:00`);

export default async function ErpQuotesPage() {
  const s = await requireSession();
  if (!seesAll(s)) redirect("/dashboard");
  const [dirSetting, wm, last, total, active, recent] = await Promise.all([
    getSetting(PICKUP_DIR_KEY), getSetting(WATERMARK_KEY), getSetting(LAST_PICKUP_KEY),
    prisma.erpQuote.count(), prisma.erpQuote.count({ where: { isActive: true, expiryDate: { gte: tpToday() } } }),
    prisma.erpQuote.findMany({ orderBy: [{ createdDate: "desc" }], take: 50, select: { id: true, quoteNo: true, kind: true, distributorCode: true, customerNameRaw: true, productModelRaw: true, unitPrice: true, createdDate: true, expiryDate: true, isActive: true, productId: true } }),
  ]);
  const envDir = process.env.ERP_QUOTE_DIR?.trim() || null;
  return (
    <div className="space-y-4">
      <PageHeader title="ERP 報價單匯入" subtitle="匯入 ERP 匯出的報價單（CSV／Excel）。下單時系統依「代理商＋終端客戶＋料號」自動帶出報價單號：先找 SPO 報價（2101），沒有再用 Price Book 報價（2110）。到期（預設建立日＋3 年）或被較新報價取代者不再使用。重複以最新為主。" />
      <section className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="card-title">1. 手動匯入（第一次整批）</h2><a className="btn-ghost btn-sm" href="/admin/erp-quotes/template">下載範本（假資料）</a></div>
        <ErpQuoteImport action={importErpQuotesAction} />
      </section>
      <section className="card space-y-2 p-4 text-sm">
        <h2 className="card-title">2. 每日自動撿檔（之後新增的報價）</h2>
        <p className="text-slate-600">IT 每天把 ERP 新報價匯出到下列資料夾；系統每天 03:00（台北時間）只匯入「建立日期晚於上次匯入」的報價，檔案不會被搬移或刪除。</p>
        <p>資料夾：<b>{envDir ?? dirSetting ?? "（尚未設定）"}</b>{envDir && <span className="text-xs text-slate-500">（由環境變數 ERP_QUOTE_DIR 設定）</span>}</p>
        <p className="text-slate-600">上次撿檔：{last ? formatDateTime(new Date(last)) : "—"}；已匯入到建立日：{wm ? formatDate(new Date(wm)) : "—"}</p>
        <div className="flex flex-wrap gap-2">
          <FormModal trigger="設定資料夾" title="ERP 報價撿檔資料夾" action={setPickupDirAction}>
            <input name="dir" className="input" defaultValue={dirSetting ?? ""} placeholder="/srv/erp-export/quotes" maxLength={300} />
          </FormModal>
          <ActionButton className="btn-secondary" action={runPickupAction}>立即撿檔一次</ActionButton>
        </div>
      </section>
      <section className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">報價單（共 {total} 筆，目前可用 {active} 筆；顯示最新 50 筆）</h2></div>
        <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="th">報價單號</th><th className="th">類型</th><th className="th">代理商</th><th className="th">終端客戶</th><th className="th">料號</th><th className="th text-right">單價</th><th className="th">建立</th><th className="th">到期</th><th className="th">狀態</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{recent.map((q) => (
            <tr key={q.id}><td className="td tabular-nums">{q.quoteNo}</td><td className="td">{q.kind}</td><td className="td">{q.distributorCode ?? "—"}</td><td className="td">{q.customerNameRaw || "—"}</td><td className="td">{q.productModelRaw}{!q.productId && <span className="ml-1 text-xs text-red-600">（料號未對應）</span>}</td>
              <td className="td text-right tabular-nums">{formatAsp(q.unitPrice)}</td><td className="td">{formatDate(q.createdDate)}</td><td className="td">{formatDate(q.expiryDate)}</td>
              <td className="td text-xs">{!q.isActive ? "已被取代" : q.expiryDate < tpToday() ? "已到期" : "可用"}</td></tr>))}</tbody></table>
        {recent.length === 0 && <p className="p-6 text-center text-sm text-slate-400">尚未匯入任何報價單</p>}
      </section>
    </div>
  );
}
