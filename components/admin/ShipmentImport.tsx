"use client";

import { useState } from "react";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import { parseTabularFileAction } from "@/app/actions/tabular";
import { importShipmentsRecordsAction } from "@/app/actions/shipments";
import { SHIPMENT_COLUMNS } from "@/lib/import/type-columns";
import { useRouter } from "next/navigation";

export default function ShipmentImport({ distributors, models }: { distributors: { code: string; name: string }[]; models: string[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dset = new Set(distributors.map((d) => d.code.toLowerCase()));
  const mset = new Set(models.map((m) => m.toLowerCase()));

  const validate = (r: Record<string, string>) => {
    const e: string[] = [];
    const code = (r.distributorCode ?? "").trim();
    const model = (r.model ?? "").trim();
    const qty = (r.qty ?? "").trim();
    const dt = (r.shipDate ?? "").trim();
    if (!code) e.push("缺少代理商代碼");
    else if (!dset.has(code.toLowerCase())) e.push("未知代理商代碼");
    if (!model) e.push("缺少型號");
    else if (!mset.has(model.toLowerCase())) e.push("未知料號");
    if (!/^-?\d+$/.test(qty) || Number(qty) === 0 || Math.abs(Number(qty)) > 100_000_000) e.push("數量須為非 0 整數（退貨可為負數）");
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(dt);
    const t = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
    if (!m || !t || t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3] || +m[1] < 2000) e.push("出貨日期格式不正確（YYYY-MM-DD）");
    return e;
  };

  return (
    <div className="space-y-3">
      <ol className="flex flex-wrap gap-2 text-xs">
        {["1. 上傳或貼上", "2. 預覽與修正", "3. 確認寫入"].map((s, i) => (
          <li key={s} className={`rounded-full px-3 py-1 ${i === 0 ? "bg-brand-50 text-brand-800 font-medium" : "bg-slate-100 text-slate-600"}`}>{s}</li>
        ))}
      </ol>
      <BulkPasteDropzone
        columns={SHIPMENT_COLUMNS}
        templateHref="/admin/shipments/template?format=xlsx"
        templateLabel="下載 Excel 範本（含範例）"
        hint="拖拉 .xlsx／.csv，或從 Excel 複製多列貼上。未知代理商、未知料號、數量與日期錯誤會標紅，可直接在表格內修改或略過該列。"
        parseFile={async (file) => { const fd = new FormData(); fd.set("file", file); return parseTabularFileAction(fd); }}
        validateRow={validate}
        confirmLabel="確認寫入"
        onConfirm={async (recs) => {
          setErr(null); setMsg(null);
          const r = await importShipmentsRecordsAction(recs.map((x) => ({
            distributorCode: x.distributorCode ?? "", model: x.model ?? "", qty: x.qty ?? "", shipDate: x.shipDate ?? "",
          })));
          if (!r.ok) { setErr(r.error + (r.errors?.length ? "：" + r.errors.map((e) => `第 ${e.row} 列 ${e.reason}`).join("；") : "")); return; }
          setMsg(r.message ?? "已匯入");
          router.refresh();
        }}
      />
      {msg && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{msg}</p>}
      {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}
