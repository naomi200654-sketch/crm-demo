import { requirePartner } from "@/lib/partner/tenant";
import { listRegistrations } from "@/lib/partner/registrations";
import { prisma } from "@/lib/prisma";
import { RegistrationBatchForm, RegistrationForm } from "@/components/partner/forms";
import { formatAsp, formatDate, formatNumber } from "@/lib/format";
import { parsePartnerTabularAction, submitRegistration, submitRegistrationsBatchAction } from "../actions";
import { registrationExpired } from "@/lib/dts-rules";

export const dynamic = "force-dynamic";
const LABEL: Record<string, [string, string]> = { PENDING: ["待審", "bg-amber-100 text-amber-800"], APPROVED: ["已核准", "bg-green-100 text-green-800"], REJECTED: ["已駁回", "bg-red-100 text-red-700"] };

export default async function Registrations({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  // 預計料號下拉：所有上架料號（只帶料號，不含任何價格）
  const [rows, products] = await Promise.all([listRegistrations(p), prisma.product.findMany({ where: { isActive: true }, select: { id: true, model: true }, orderBy: { model: "asc" }, take: 2000 })]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">客戶報備</h1>
      <section className="card space-y-3 p-4">
        <h2 className="card-title">新增報備</h2>
        <p className="text-xs text-slate-500">送出後狀態為「待審」，由原廠業務確認客戶歸屬與重複後核准。核准後的資料不可修改。</p>
        <RegistrationForm action={submitRegistration.bind(null, code)} products={products.map((x) => ({ id: x.id, model: x.model }))} />
        <RegistrationBatchForm
          templateHref={`/partner/${code}/registrations/template`}
          parseFileAction={parsePartnerTabularAction.bind(null, code)}
          action={submitRegistrationsBatchAction.bind(null, code)}
        />
      </section>
      <section className="card overflow-x-auto">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">報備紀錄（{rows.length}）</h2></div>
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">客戶</th><th className="th">窗口</th><th className="th">應用</th><th className="th text-right">預估量</th><th className="th">狀態</th><th className="th">送出日</th><th className="th">說明</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="td font-medium">{r.nameEn}{r.nameZh && <div className="text-xs text-slate-500">{r.nameZh}</div>}</td>
                <td className="td">{r.contactName}</td><td className="td">{r.application}{(r.productModel || r.projectName || r.targetPrice != null) && <div className="text-xs text-slate-500">{[r.projectName, r.productModel, r.targetPrice != null ? formatAsp(r.targetPrice) : null].filter(Boolean).join("・")}</div>}</td>
                <td className="td text-right tabular-nums">{formatNumber(r.estQty)}</td>
                <td className="td"><span className={`badge ${LABEL[r.status]?.[1] ?? ""}`}>{LABEL[r.status]?.[0] ?? r.status}</span>{registrationExpired(r) && <div className="mt-1"><span className="badge bg-red-100 text-red-700">已逾期，須重新確認</span></div>}</td>
                <td className="td">{formatDate(r.createdAt)}</td>
                <td className="td text-xs text-slate-600">{r.status === "REJECTED" ? `駁回理由：${r.rejectReason ?? "—"}` : r.status === "APPROVED" ? "已建立正式客戶" : "等待業務確認"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">尚無報備紀錄</p>}
      </section>
    </div>
  );
}
