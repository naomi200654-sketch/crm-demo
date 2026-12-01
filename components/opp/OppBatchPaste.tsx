"use client";

import { useState, useTransition } from "react";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import { parseTabularFileAction } from "@/app/actions/tabular";
import { createOpportunitiesBatch } from "@/app/actions/opportunities";
import { OPP_PASTE_COLUMNS } from "@/lib/import/type-columns";
import { useRouter } from "next/navigation";
import type { OptCustomer, OptProduct, OptStage } from "./OppFields";

export default function OppBatchPaste({ customers, products, stages }: { customers: OptCustomer[]; products: OptProduct[]; stages: OptStage[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byCust = new Map<string, string[]>();
  for (const c of customers) for (const n of [c.name, c.nameZh]) if (n) {
    const k = n.normalize("NFKC").trim().toLowerCase();
    byCust.set(k, [...new Set([...(byCust.get(k) ?? []), c.id])]);
  }
  const byModel = new Map(products.map((p) => [p.model.trim().toUpperCase(), p]));
  const byStage = new Map(stages.map((s) => [s.name.trim().toLowerCase(), s]));

  if (!open) {
    return <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Excel 批次貼上新增商機</button>;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="card w-full max-w-5xl space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Excel 批次貼上新增商機</h2>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(false)}>關閉</button>
        </div>
        <p className="text-sm text-slate-600">欄位：客戶、料號、數量，以及選填的單價、階段、量產月（YYYY-MM）。單價空白時帶入該料號 ASP；階段空白為 NBO。</p>
        <BulkPasteDropzone
          columns={OPP_PASTE_COLUMNS}
          parseFile={async (file) => { const fd = new FormData(); fd.set("file", file); return parseTabularFileAction(fd); }}
          validateRow={(r) => {
            const e: string[] = [];
            const ck = (r.customer ?? "").normalize("NFKC").trim().toLowerCase();
            const ids = byCust.get(ck);
            if (!ck) e.push("缺少客戶");
            else if (!ids) e.push("找不到客戶");
            else if (ids.length > 1) e.push("客戶名稱對應到多筆，請用更完整名稱");
            const p = byModel.get((r.model ?? "").trim().toUpperCase());
            if (!(r.model ?? "").trim()) e.push("缺少料號");
            else if (!p) e.push("未知料號");
            if (!/^\d+$/.test((r.qty ?? "").trim()) || Number(r.qty) < 0) e.push("數量須為整數");
            if ((r.price ?? "").trim() && !Number.isFinite(Number(r.price))) e.push("單價須為數字");
            if ((r.stage ?? "").trim() && !byStage.has((r.stage ?? "").trim().toLowerCase())) e.push("未知階段（請用 NBO、Pending、EVB…）");
            if ((r.closeMonth ?? "").trim() && !/^\d{4}-\d{2}$/.test((r.closeMonth ?? "").trim())) e.push("量產月須為 YYYY-MM");
            return e;
          }}
          confirmLabel="確認建立"
          onConfirm={(recs) => start(async () => {
            setErr(null); setMsg(null);
            const payload = recs.map((r) => {
              const p = byModel.get((r.model ?? "").trim().toUpperCase())!;
              const stage = byStage.get((r.stage ?? "").trim().toLowerCase());
              const price = (r.price ?? "").trim() ? Number(r.price) : p.asp;
              return {
                customerId: byCust.get((r.customer ?? "").normalize("NFKC").trim().toLowerCase())![0],
                productId: p.id,
                qty: Number(r.qty),
                price,
                stageId: stage?.id,
                closeMonth: (r.closeMonth ?? "").trim() || undefined,
              };
            });
            const r = await createOpportunitiesBatch(payload);
            if (!r.ok) { setErr(r.error); return; }
            setMsg(r.message ?? "已新增");
            router.refresh();
            setOpen(false);
          })}
        />
        {pending && <p className="text-sm text-slate-500">建立中…</p>}
        {msg && <p className="text-sm text-green-800">{msg}</p>}
        {err && <p className="text-sm text-red-700">{err}</p>}
      </div>
    </div>
  );
}
