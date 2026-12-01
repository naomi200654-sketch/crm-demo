"use client";

import { useRef, useState, useTransition } from "react";
import type { DataImportResult } from "@/app/actions/data-import";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import { parseTabularFileAction } from "@/app/actions/tabular";
import { IMPORT_TYPE_COLUMNS } from "@/lib/import/type-columns";
import { csvFileFromRecords, type ColumnDef } from "@/lib/import/tabular-paste";

type T = { key: string; label: string; dryRunOnly: boolean };
const ACT: Record<string, [string, string]> = { create: ["新增", "bg-green-100 text-green-800"], update: ["更新", "bg-sky-100 text-sky-800"], skip: ["略過", "bg-slate-100 text-slate-600"], conflict: ["衝突", "bg-amber-100 text-amber-800"], error: ["錯誤", "bg-red-100 text-red-700"] };

export default function DataImport({ action, types, distributors }: { action: (fd: FormData) => Promise<DataImportResult>; types: T[]; distributors: { code: string; name: string }[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [res, setRes] = useState<DataImportResult | null>(null);
  const [pending, start] = useTransition();
  const [fileKey, setFileKey] = useState(0);
  const [pickedType, setPickedType] = useState("");
  const [extraFile, setExtraFile] = useState<File | null>(null);
  const [fileLabel, setFileLabel] = useState<string | null>(null);
  const [pasteMode, setPasteMode] = useState(false);

  const submit = (mode: "preview" | "apply") => {
    const fd = new FormData(formRef.current!);
    fd.set("mode", mode);
    if (extraFile) fd.set("file", extraFile);
    start(async () => setRes(await action(fd)));
  };
  const ok = res && res.ok ? res : null;
  const step = ok ? (ok.applied ? 3 : 2) : 1;
  const columns: ColumnDef[] = pickedType && IMPORT_TYPE_COLUMNS[pickedType] ? IMPORT_TYPE_COLUMNS[pickedType] : [];

  const setFile = (f: File | null, label?: string) => {
    setExtraFile(f);
    setFileLabel(f ? (label ?? f.name) : null);
    setRes(null);
  };

  return (
    <form ref={formRef} className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit("preview"); }}>
      <ol className="flex flex-wrap gap-2 text-xs">
        {["1. 上傳或貼上", "2. 預覽與修正", "3. 確認寫入"].map((s, i) => (
          <li key={s} className={`rounded-full px-3 py-1 ${step === i + 1 ? "bg-brand-50 text-brand-800 font-medium" : "bg-slate-100 text-slate-600"}`}>{s}</li>
        ))}
      </ol>
      <section className="card grid gap-3 p-4 md:grid-cols-3">
        <div className="md:col-span-3 space-y-2">
          <label className="label">檔案（.csv／.xlsx，10MB 內）</label>
          <div
            className="rounded-lg border-2 border-dashed border-slate-200 bg-slate-50/70 p-4 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}
          >
            <p className="text-sm text-slate-700">將檔案拖到這裡，或選擇檔案。也可改用下方「從 Excel 貼上多列」。</p>
            <input key={fileKey} name="file" type="file" accept=".csv,.xlsx" className="input mt-2" onChange={(e) => { setFile(e.target.files?.[0] ?? null); }} />
            {fileLabel && <p className="mt-1 text-xs text-slate-500">目前檔案：{fileLabel}</p>}
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setPasteMode((v) => !v)}>從 Excel 貼上多列</button>
          {pasteMode && (
            <div className="rounded-lg border border-slate-200 p-3">
              {!pickedType ? <p className="text-sm text-amber-800">請先在下方選擇匯入類型，再貼上或上傳清單。</p> : (
                <BulkPasteDropzone
                  columns={columns}
                  parseFile={async (file) => { const fd = new FormData(); fd.set("file", file); return parseTabularFileAction(fd); }}
                  validateRow={(r) => columns.filter((c) => c.required && !(r[c.key] ?? "").trim()).map((c) => `缺少「${c.label}」`)}
                  confirmLabel="帶入預覽"
                  hint="修正後按確認，會組成 CSV 並進入既有的 dry-run 預覽。"
                  onConfirm={(recs) => {
                    const f = csvFileFromRecords(recs, columns, `paste-${pickedType}.csv`);
                    setFile(f, f.name);
                    setPasteMode(false);
                  }}
                />
              )}
            </div>
          )}
        </div>
        <div><label className="label">類型</label>
          <select name="type" className="input" value={pickedType} onChange={(e) => setPickedType(e.target.value)}>
            <option value="">依檔名自動判斷</option>{types.map((t) => <option key={t.key} value={t.key}>{t.label}{t.dryRunOnly ? "（僅預覽）" : ""}</option>)}
          </select></div>
        <div><label className="label">工作表</label>
          <select name="sheet" className="input" defaultValue="" key={ok ? ok.sheets.map((s) => s.name).join("|") : "none"}>
            <option value="">自動選擇</option>{ok?.sheets.map((s) => <option key={s.name} value={s.name}>{s.name}（{s.rows} 列）</option>)}</select></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label">標題列</label><input name="headerRow" type="number" min={1} max={200} className="input" placeholder={ok?.headerRow ? `自動：${ok.headerRow}` : "自動"} /></div>
          <div><label className="label">表頭列數</label><select name="twoRowHeader" className="input" defaultValue=""><option value="">自動</option><option value="0">單列</option><option value="1">雙列合併</option></select></div>
        </div>
        <div><label className="label">指定代理商（檔名無法判斷時）</label>
          <select name="distributorCode" className="input" defaultValue=""><option value="">依檔名／欄位</option>{distributors.map((d) => <option key={d.code} value={d.code}>{d.code}｜{d.name}</option>)}</select></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label">金額幣別</label><select name="currency" className="input" defaultValue="USD"><option value="USD">USD</option><option value="TWD">TWD（以預算匯率換算）</option></select></div>
          <div><label className="label">價格書生效日</label><input name="effectiveDate" type="date" className="input" /></div>
        </div>
        <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="includeWorkEmail" /> 匯入公司網域 email（個人信箱永不匯入）</label>
        <div className="flex gap-2 md:col-span-3">
          <button className="btn-primary" disabled={pending}>{pending ? "處理中…" : "預覽（dry-run）"}</button>
          {res && <button type="button" className="btn-secondary" onClick={() => { setRes(null); setFileKey((k) => k + 1); setFile(null); formRef.current?.reset(); setPickedType(""); }}>清除</button>}
        </div>
      </section>

      {res && !res.ok && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{res.error}</p>}
      {ok && (
        <>
          <section className="card space-y-3 p-4">
            <h2 className="card-title">{ok.applied ? "匯入完成" : "預覽結果（尚未寫入）"}：{ok.typeLabel}{ok.sheet && `・工作表「${ok.sheet}」`}{ok.headerRow && `・標題列 ${ok.headerRow}${ok.headerRows === 2 ? "（雙列）" : ""}`}</h2>
            <div className="flex flex-wrap gap-2 text-sm">
              <span className="badge bg-slate-100">資料列 {ok.report.rows}</span>
              <span className="badge bg-green-100 text-green-800">新增 {ok.report.created}</span>
              <span className="badge bg-sky-100 text-sky-800">更新 {ok.report.updated}</span>
              <span className="badge bg-slate-100">略過 {ok.report.skipped}</span>
              <span className="badge bg-amber-100 text-amber-800">疑似重複 {ok.report.possibleDuplicate}</span>
              <span className="badge bg-amber-100 text-amber-800">衝突 {ok.report.conflicts.length}</span>
              <span className="badge bg-red-100 text-red-700">錯誤 {ok.report.errors.length}</span>
              <span className="badge bg-slate-100">丟棄個人 email {ok.report.droppedEmails}</span>
              {Object.entries(ok.report.extra).filter(([k]) => k !== "effective").map(([k, v]) => <span key={k} className="badge bg-slate-50 text-slate-600">{k} {v}</span>)}
            </div>
            {!ok.applied && !ok.dryRunOnly && (
              <div className="space-y-2 rounded-lg border border-brand-200 bg-brand-50 p-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" /> 我已檢視預覽與欄位對應，確認寫入資料庫（會建立匯入批次並記錄稽核）</label>
                <button type="button" className="btn-primary" disabled={pending} onClick={() => submit("apply")}>{pending ? "匯入中…" : "確認匯入"}</button>
              </div>
            )}
            {ok.dryRunOnly && <p className="text-sm text-slate-600">此類型目前只提供預覽驗證，不會寫入資料庫。</p>}
          </section>

          {ok.report.mapping.length > 0 && (
            <section className="card overflow-x-auto">
              <h2 className="card-title border-b border-slate-100 px-4 py-3">欄位對應（可手動調整後重新預覽；未對應欄位會放入備註）</h2>
              <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">#</th><th className="th">檔案標頭</th><th className="th">對應到</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{ok.report.mapping.map((m) => (
                  <tr key={m.index}><td className="td text-xs text-slate-500">{m.index + 1}</td><td className="td text-sm">{m.header}</td>
                    <td className="td"><select name={`map_${m.index}`} className="input py-1 text-sm" defaultValue="__auto">
                      <option value="__auto">{m.field ? `（自動）${m.label ?? m.field}` : "（自動）未對應"}</option>
                      <option value="">— 忽略此欄 —</option>
                      {ok.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                    </select></td></tr>
                ))}</tbody></table>
            </section>
          )}

          <section className="card overflow-x-auto">
            <h2 className="card-title border-b border-slate-100 px-4 py-3">前 20 列預覽</h2>
            <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">列</th><th className="th">動作</th><th className="th">內容</th><th className="th">警告</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{ok.report.preview.map((p, i) => (
                <tr key={i}><td className="td text-xs">{p.rowNo}</td><td className="td"><span className={`badge ${ACT[p.action]?.[1] ?? ""}`}>{ACT[p.action]?.[0] ?? p.action}</span></td>
                  <td className="td text-sm">{p.summary}</td><td className="td text-xs text-amber-700">{p.warnings.join("；")}</td></tr>
              ))}</tbody></table>
          </section>

          {(ok.report.warnings.length > 0 || ok.report.errors.length > 0 || ok.report.conflicts.length > 0) && (
            <section className="card space-y-2 p-4 text-sm">
              {ok.report.conflicts.length > 0 && <div><h3 className="font-semibold text-amber-800">衝突（不覆寫，待審）</h3><ul className="list-disc pl-5">{ok.report.conflicts.map((c, i) => <li key={i}>第 {c.row} 列 {c.name} ↔ {c.existing}：{c.note}</li>)}</ul></div>}
              {ok.report.errors.length > 0 && <div><h3 className="font-semibold text-red-700">錯誤</h3><ul className="list-disc pl-5">{ok.report.errors.map((e, i) => <li key={i}>第 {e.row} 列：{e.reason}</li>)}</ul></div>}
              {ok.report.warnings.length > 0 && <div><h3 className="font-semibold text-slate-700">警告</h3><ul className="list-disc pl-5 text-slate-600">{ok.report.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
            </section>
          )}
        </>
      )}
    </form>
  );
}
