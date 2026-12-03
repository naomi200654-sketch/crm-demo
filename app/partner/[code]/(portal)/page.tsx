import { partnerDocsEnabled } from "@/lib/partner/features";
import Link from "next/link";
import { requirePartner } from "@/lib/partner/tenant";
import { prisma } from "@/lib/prisma";
import { formatDate } from "@/lib/format";
import { safeColor } from "@/lib/partner/brand";

export const dynamic = "force-dynamic";

export default async function PartnerHome({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const accent = safeColor(p.distributor.brandColor);
  const [pending, approved, openingCount, posCount, docCount, openReq, orderCount] = await Promise.all([
    prisma.customerRegistration.count({ where: { distributorId: p.distributorId, status: "PENDING" } }),
    prisma.customerRegistration.count({ where: { distributorId: p.distributorId, status: "APPROVED" } }),
    prisma.inventoryOpening.count({ where: { distributorId: p.distributorId } }),
    prisma.posSale.count({ where: { distributorId: p.distributorId } }),
    prisma.distributorDocument.count({ where: { distributorId: p.distributorId, visibility: "PARTNER_VISIBLE" } }),
    prisma.openingChangeRequest.count({ where: { distributorId: p.distributorId, status: "PENDING" } }),
    prisma.distributorOrder.count({ where: { distributorId: p.distributorId } }),
  ]);
  const base = `/partner/${code}`;
  const Card = ({ href, title, value, note }: { href: string; title: string; value: string; note?: string }) => (
    <Link href={href} className="card block p-4 hover:border-slate-400">
      <div className="text-xs font-medium text-slate-500">{title}</div>
      <div className="mt-1 text-2xl font-bold text-slate-800">{value}</div>
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </Link>
  );
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-800">歡迎，{p.userName}</h1>
        <p className="text-sm text-slate-500">{formatDate(new Date())}・{p.distributor.name}</p>
      </div>

      <ol className="card grid gap-3 p-4 text-sm sm:grid-cols-3">
        <li><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">1</span>報備新客戶，等待原廠核准</li>
        <li><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">2</span>查價並送出訂單</li>
        <li><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">3</span>每月回填 POS 銷售明細（賣給終端客戶的每一筆銷售）並核對庫存</li>
      </ol>

      <Link href={`${base}/orders/new`} className="card flex items-center justify-between gap-4 p-5 transition hover:shadow-sm" style={{ borderColor: accent }}>
        <div>
          <div className="text-lg font-bold text-slate-800">新增訂單</div>
          <p className="mt-1 text-sm text-slate-600">選擇已核准的客戶與料號，系統會自動帶出單價，確認後送出給原廠業務。</p>
        </div>
        <span className="btn-primary shrink-0">開始下單</span>
      </Link>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card href={`${base}/orders`} title="我的訂單" value={`${orderCount} 筆`} note="查看訂單狀態與明細" />
        <Card href={`${base}/registrations`} title="客戶報備" value={`${pending} 待審`} note={`已核准 ${approved} 家。新客戶請先報備，核准後才能指定在訂單上。`} />
        <Card href={`${base}/opening`} title="期初庫存" value={openingCount > 0 ? "已鎖定" : "尚未填寫"} note={openReq > 0 ? `${openReq} 筆修改申請待審。期初是本系統啟用時您手上的庫存，送出後即鎖定。` : "期初是本系統啟用時您手上的庫存，送出後即鎖定。"} />
        <Card href={`${base}/pos`} title="POS 銷售明細回填" value={`${posCount} 筆`} note="POS（Point of Sale）＝您每一筆賣給終端客戶的銷售（不是庫存）：客戶、料號、數量、日期，可單筆輸入或上傳 Excel。" />
        <Card href={`${base}/inventory`} title="庫存查詢" value="推算庫存" note="期初＋原廠出貨－已回報銷貨，截至前一個月底。" />
        {partnerDocsEnabled()
          ? <Card href={`${base}/documents`} title="文件／報告專區" value={`${docCount} 份`} note="下載或上傳月報與相關文件。" />
          : <div className="card cursor-not-allowed p-4 opacity-60" aria-disabled="true"><div className="text-sm font-medium text-slate-600">文件／報告專區</div><div className="mt-1 text-xs text-slate-500">第一階段暫未開放</div></div>}
      </div>
    </div>
  );
}
