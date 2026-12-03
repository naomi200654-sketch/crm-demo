"use client";

import { useState, useTransition } from "react";
import type { ImportReport } from "@/lib/erp-quotes/service";
import type { QuoteImportResult } from "@/app/actions/erp-quotes";

/** ERP 報價單匯入：先預覽（重複清單、無法對應的主檔、錯誤列），確認後寫入 */
export default function ErpQuoteImport({ action }: { action: (fd: FormData) => Promise<QuoteImportResult> }) {
  const [file, setFile] = useState<File | null>(null);
  const [rep, setRep] = useState<ImportReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (dryRun: boolean) => {
    if (!file) { setErr("請選擇檔案"); return; }
    const fd = new FormData(); fd.set("file", file); fd.set("dryRun", dryRun ? "1" : "0");
    start(async () => { const r = await action(fd); if (r.ok) { setRep(r.report); setErr(null); } else { setErr(r.error); setRep(null); } });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="file" accept=".csv,.xlsx" className="text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRep(null); }} />
        <button className="btn-secondary" disabled={pending || !file} onClick={() => run(true)}>{pending ? "處理中…" : "預覽檢核"}</button>
        {rep?.dryRun && <button className="btn-primary" disabled={pending} onClick={() => run(false)}>確認匯入</button>}
      </div>
      {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {rep && (
        <div className="space-y-2 text-sm">
          <p className={rep.dryRun ? "text-slate-700" : "font-medium text-green-800"}>
            {rep.dryRun ? "預覽：" : "已匯入："}共 {rep.totalRows} 列，可用 {rep.parsed} 列；檔內重複 {rep.inFileDuplicates.length} 組；錯誤 {rep.errors.length} 列；主檔無法對應 {rep.unresolved.length} 列
            {!rep.dryRun && `；新增 ${rep.created}、更新 ${rep.updated}、停用較舊報價 ${rep.supersededInDb}`}
          </p>
          {rep.inFileDuplicates.length > 0 && (
            <details open className="rounded border border-amber-200 bg-amber-50 p-2"><summary className="cursor-pointer font-medium text-amber-900">重複清單（以最新為主，請人工確認被捨棄的是否真的該刪）</summary>
              <table className="mt-2 w-full text-xs"><thead><tr className="text-left"><th className="pr-2">保留</th><th className="pr-2">捨棄</th><th>原因</th></tr></thead>
                <tbody>{rep.inFileDuplicates.slice(0, 300).map((d, i) => <tr key={i} className="border-t border-amber-200 align-top"><td className="pr-2">{d.kept}</td><td className="pr-2">{d.dropped.join("\n")}</td><td>{d.reason === "SUPERSEDED" ? "被較新報價取代" : "同一報價行重複"}</td></tr>)}</tbody></table>
            </details>)}
          {rep.unresolved.length > 0 && (
            <details className="rounded border border-slate-200 p-2"><summary className="cursor-pointer">主檔無法對應（仍會匯入，但無法自動比對）</summary>
              <ul className="mt-1 list-disc pl-5 text-xs">{rep.unresolved.slice(0, 300).map((u, i) => <li key={i}>第 {u.rowNo} 列 {u.quoteNo}：{u.what}</li>)}</ul></details>)}
          {rep.errors.length > 0 && (
            <details className="rounded border border-red-200 p-2"><summary className="cursor-pointer text-red-700">錯誤列（不會匯入）</summary>
              <ul className="mt-1 list-disc pl-5 text-xs">{rep.errors.slice(0, 300).map((u, i) => <li key={i}>第 {u.rowNo} 列：{u.reason}</li>)}</ul></details>)}
        </div>
      )}
    </div>
  );
}
