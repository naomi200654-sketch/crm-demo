"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { ingestGrid, parseDelimitedText, type ColumnDef } from "@/lib/import/tabular-paste";

export type ParsedGridResult = { ok: true; rows: string[][] } | { ok: false; error: string };

type Row = { uid: string; values: Record<string, string>; errors: string[]; skipped: boolean };

let seq = 0;
const nid = () => `r${Date.now().toString(36)}-${++seq}`;

export default function BulkPasteDropzone({
  columns, parseFile, validateRow, onConfirm, confirmLabel = "確認匯入",
  title = "拖拉上傳或從 Excel 貼上多列", hint, templateHref, templateLabel = "下載 Excel 範本",
  disabled, allOrNothing,
}: {
  columns: ColumnDef[];
  parseFile: (file: File) => Promise<ParsedGridResult>;
  validateRow: (rec: Record<string, string>, index: number) => string[];
  onConfirm: (validRecords: Record<string, string>[]) => void | Promise<void>;
  confirmLabel?: string;
  title?: string;
  hint?: string;
  templateHref?: string;
  templateLabel?: string;
  disabled?: boolean;
  allOrNothing?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [headerNote, setHeaderNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");

  const applyGrid = useCallback((grid: string[][]) => {
    const { headerDetected, records } = ingestGrid(grid, columns);
    setHeaderNote(headerDetected ? "已自動辨識標題列並對應欄位" : "未偵測到標題列，已依欄位順序對應");
    setRows(records.map((values, i) => ({
      uid: nid(), values, skipped: false, errors: validateRow(values, i),
    })));
    setMsg(null);
    setPasteOpen(false);
    setPasteText("");
  }, [columns, validateRow]);

  const onFiles = async (files: FileList | File[] | null) => {
    const f = files?.[0];
    if (!f || disabled) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await parseFile(f);
      if (!r.ok) { setMsg(r.error); return; }
      if (!r.rows.length) { setMsg("檔案沒有資料列"); return; }
      applyGrid(r.rows);
    } catch {
      setMsg("讀取檔案失敗，請改用 .xlsx 或 .csv");
    } finally { setBusy(false); }
  };

  const updateCell = (uid: string, key: string, value: string) => {
    setRows((prev) => prev.map((r, i) => {
      if (r.uid !== uid) return r;
      const values = { ...r.values, [key]: value };
      return { ...r, values, errors: validateRow(values, i) };
    }));
  };

  const revalidateAll = (next: Row[]) => next.map((r, i) => ({ ...r, errors: r.skipped ? [] : validateRow(r.values, i) }));

  const valid = useMemo(() => rows.filter((r) => !r.skipped && r.errors.length === 0), [rows]);
  const bad = useMemo(() => rows.filter((r) => !r.skipped && r.errors.length > 0), [rows]);
  const skipped = useMemo(() => rows.filter((r) => r.skipped).length, [rows]);
  const blockedByErrors = Boolean(allOrNothing && bad.length > 0);

  const confirm = async () => {
    if (!valid.length || blockedByErrors || busy || disabled) return;
    setBusy(true);
    try { await onConfirm(valid.map((r) => r.values)); }
    catch (e) { setMsg(e instanceof Error ? e.message : "送出失敗"); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-800">{title}</p>
        {templateHref && <a href={templateHref} className="btn-ghost btn-sm">{templateLabel}</a>}
      </div>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}

      <div
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void onFiles(e.dataTransfer.files); }}
        className={`rounded-lg border-2 border-dashed p-5 text-center transition ${drag ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-slate-50/70"} ${disabled ? "opacity-50" : ""}`}
      >
        <p className="text-sm text-slate-700">將 .xlsx／.csv 拖到這裡，或</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="btn-secondary btn-sm" disabled={disabled || busy} onClick={() => inputRef.current?.click()}>{busy ? "讀取中…" : "選擇檔案"}</button>
          <button type="button" className="btn-ghost btn-sm" disabled={disabled} onClick={() => setPasteOpen((v) => !v)}>從 Excel 貼上多列</button>
        </div>
        <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
      </div>

      {pasteOpen && (
        <div className="space-y-2">
          <textarea
            className="input font-mono text-xs min-h-[8rem]"
            placeholder={`從 Excel 或 Google Sheets 複製後貼上（含或不含標題列皆可）\n例如：${columns.map((c) => c.label).join("\t")}`}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            onPaste={(e) => {
              const clip = e.clipboardData.getData("text");
              if (clip.includes("\t") || clip.includes("\n")) {
                e.preventDefault();
                applyGrid(parseDelimitedText(clip));
              }
            }}
          />
          <div className="flex gap-2">
            <button type="button" className="btn-primary btn-sm" disabled={!pasteText.trim()} onClick={() => applyGrid(parseDelimitedText(pasteText))}>解析貼上內容</button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => { setPasteOpen(false); setPasteText(""); }}>取消</button>
          </div>
        </div>
      )}

      {msg && <p className="text-sm text-rose-700 bg-rose-50 border border-rose-100 rounded px-3 py-2">{msg}</p>}

      {rows.length > 0 && (
        <div className="space-y-2">
          {headerNote && <p className="text-xs text-slate-500">{headerNote}</p>}
          <p className="text-sm">
            共 {rows.length} 列：<span className="text-emerald-700 font-medium">{valid.length} 筆有效</span>
            {bad.length > 0 && <>、 <span className="text-rose-700 font-medium">{bad.length} 筆待修正</span></>}
            {skipped > 0 && <>、 {skipped} 筆已略過</>}
          </p>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2 py-1.5 text-left w-10">#</th>
                  {columns.map((c) => <th key={c.key} className="px-2 py-1.5 text-left whitespace-nowrap">{c.label}{c.required ? " *" : ""}</th>)}
                  <th className="px-2 py-1.5 text-left">檢核</th>
                  <th className="px-2 py-1.5 w-28" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const badRow = !r.skipped && r.errors.length > 0;
                  return (
                    <tr key={r.uid} className={r.skipped ? "bg-slate-50 text-slate-400" : badRow ? "bg-rose-50" : "bg-white"}>
                      <td className="px-2 py-1 text-slate-400">{i + 1}</td>
                      {columns.map((c) => (
                        <td key={c.key} className="px-1 py-0.5">
                          <input
                            className={`input py-1 text-xs ${r.skipped ? "opacity-50" : ""}`}
                            value={r.values[c.key] ?? ""}
                            disabled={r.skipped || disabled}
                            onChange={(e) => updateCell(r.uid, c.key, e.target.value)}
                          />
                        </td>
                      ))}
                      <td className="px-2 py-1 text-xs text-rose-700 whitespace-pre-wrap min-w-[8rem]">{r.skipped ? "已略過" : r.errors.join("；") || "OK"}</td>
                      <td className="px-1 py-1 whitespace-nowrap">
                        {!allOrNothing && <button type="button" className="btn-ghost btn-sm" onClick={() => setRows((p) => revalidateAll(p.map((x) => x.uid === r.uid ? { ...x, skipped: !x.skipped } : x)))}>{r.skipped ? "恢復" : "略過"}</button>}
                        <button type="button" className="btn-ghost btn-sm text-rose-700" onClick={() => setRows((p) => revalidateAll(p.filter((x) => x.uid !== r.uid)))}>刪除</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" disabled={!valid.length || blockedByErrors || busy || disabled} onClick={() => void confirm()}>
              {busy ? "處理中…" : `${confirmLabel}（${valid.length} 筆）`}
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => { setRows([]); setHeaderNote(null); setMsg(null); }}>清除預覽</button>
            {blockedByErrors && <span className="text-xs font-medium text-rose-700">請先修正或刪除錯誤列</span>}
          </div>
        </div>
      )}
    </div>
  );
}
