"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Tag, RegionBadge } from "@/components/server-ui";
import { formatAsp, formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { batchMoveOpportunities, batchTransferOpportunities } from "@/app/actions/opportunities";
import { useRouter } from "next/navigation";
import type { OptStage, OptUser } from "./OppFields";

export type ListRow = {
  id: string; isDemo?: boolean; qty: number; price: number; closeMonth: string; application: string | null; stageId: string;
  amount: number; forecast: number; monthly: number; stale: boolean; touched: Date; latestProgress: string | null;
  customer: { name: string; region: string; distributor: { name: string } | null };
  product: { model: string }; owner: { name: string };
};

export default function OppListBatch({ rows, stages, users, canTransfer }: {
  rows: ListRow[]; stages: OptStage[]; users: OptUser[]; canTransfer: boolean;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [stageId, setStageId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ids = useMemo(() => Object.keys(sel).filter((k) => sel[k]), [sel]);
  const lost = stages.find((s) => s.id === stageId)?.isLost;
  const stageName = new Map(stages.map((st) => [st.id, st]));
  const allChecked = rows.length > 0 && rows.every((r) => sel[r.id]);

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => {
    setErr(null); setMsg(null);
    const r = await fn();
    if (!r.ok) { setErr(("error" in r && r.error) || "失敗"); return; }
    setMsg(r.message ?? "已完成");
    setSel({});
    router.refresh();
  });

  return (
    <div className="space-y-3">
      {ids.length > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm md:flex-row md:flex-wrap md:items-end md:gap-2">
          <span className="font-medium text-brand-900 md:self-center">已選 {ids.length} 筆</span>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
            <label className="flex flex-col gap-1 text-xs md:w-44">
              <span>批次改階段</span>
              <select className="input py-1.5" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                <option value="">請選擇</option>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            {lost && (
              <label className="flex flex-col gap-1 text-xs md:w-48">
                <span>轉為 Fail 原因 *</span>
                <input className="input py-1.5" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="必填" />
              </label>
            )}
            <button type="button" className="btn-primary btn-sm w-full sm:w-auto" disabled={!stageId || pending} onClick={() => run(() => batchMoveOpportunities({ ids, stageId, reason }))}>套用階段</button>
          </div>
          {canTransfer && (
            <div className="flex flex-col gap-2 border-t border-brand-200 pt-2 sm:flex-row sm:flex-wrap sm:items-end md:border-l md:border-t-0 md:pl-2 md:pt-0">
              <label className="flex flex-col gap-1 text-xs md:w-44">
                <span>批次改負責業務</span>
                <select className="input py-1.5" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                  <option value="">請選擇</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <button type="button" className="btn-secondary btn-sm w-full sm:w-auto" disabled={!ownerId || pending} onClick={() => run(() => batchTransferOpportunities({ ids, ownerId }))}>套用業務</button>
            </div>
          )}
        </div>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
      {msg && <p className="text-sm text-green-800">{msg}</p>}
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th w-8"><input type="checkbox" checked={allChecked} onChange={(e) => {
                const on = e.target.checked;
                setSel(on ? Object.fromEntries(rows.map((r) => [r.id, true])) : {});
              }} /></th>
              <th className="th">客戶</th><th className="th">型號</th><th className="th">階段</th><th className="th text-right">數量</th><th className="th text-right">單價</th><th className="th text-right">總額</th><th className="th text-right">Forecast</th><th className="th text-right">月潛在營收</th><th className="th">量產月</th><th className="th">最後更新</th><th className="th">區域</th><th className="th">代理商</th><th className="th">業務</th><th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((o) => {
              const st = stageName.get(o.stageId);
              return (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="td"><input type="checkbox" checked={!!sel[o.id]} onChange={(e) => setSel((s) => ({ ...s, [o.id]: e.target.checked }))} /></td>
                  <td className="td"><Link href={`/opportunities/${o.id}`} className="font-medium text-brand-700 hover:underline">{o.customer.name}</Link>{o.isDemo && <> <Tag tone="gray">範例</Tag></>}</td>
                  <td className="td">{o.product.model}</td>
                  <td className="td"><Tag tone={st?.isLost ? "red" : st?.name === "MP" ? "green" : "blue"}>{st?.name}・{st?.probability}%</Tag>{o.stale && <div className="mt-1"><Tag tone="amber">建議結案</Tag></div>}</td>
                  <td className="td text-right tabular-nums">{formatNumber(o.qty)}</td>
                  <td className="td text-right tabular-nums">{formatAsp(o.price)}</td>
                  <td className="td text-right tabular-nums">{formatCurrency(o.amount)}</td>
                  <td className="td text-right font-medium tabular-nums">{formatCurrency(o.forecast)}</td>
                  <td className="td text-right tabular-nums">{formatCurrency(o.monthly)}</td>
                  <td className="td">{o.closeMonth.replace("-", "/")}</td>
                  <td className="td text-xs" title={o.latestProgress ?? ""}>{formatDate(o.touched)}</td>
                  <td className="td"><RegionBadge region={o.customer.region} /></td>
                  <td className="td">{o.customer.distributor?.name ?? "直銷"}</td>
                  <td className="td">{o.owner.name}</td>
                  <td className="td"><Link href={`/opportunities?view=list&new=1&copy=${o.id}`} className="btn-ghost btn-sm">複製一筆</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <div className="p-6 text-center text-sm text-slate-500">沒有符合條件的商機</div>}
      </div>
    </div>
  );
}
