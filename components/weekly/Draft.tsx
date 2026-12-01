"use client";

import { useState } from "react";
import { Copy, Download } from "lucide-react";
import { logWeeklyExport } from "@/app/actions/weekly";

type D = { key: string; name: string; text: string };

export default function WeeklyDraft({ drafts, week }: { drafts: D[]; week: string }) {
  const [key, setKey] = useState(drafts[0]?.key ?? "");
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(drafts.map((d) => [d.key, d.text])));
  const [msg, setMsg] = useState("");
  const cur = drafts.find((d) => d.key === key);
  if (!cur) return <p className="card p-6 text-center text-sm text-slate-400">本週沒有可彙整的資料</p>;
  const text = texts[key] ?? cur.text;

  async function copy() {
    try { await navigator.clipboard.writeText(text); setMsg("已複製"); } catch { setMsg("瀏覽器不允許自動複製，請手動全選複製"); }
    void logWeeklyExport(week, "copy");
  }
  function download() {
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `weekly-report-${week}-${cur!.name.replace(/[^\w一-鿿-]/g, "")}.md`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    setMsg("已下載");
    void logWeeklyExport(week, "download");
  }

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {drafts.length > 1 && (
          <select className="input !w-auto" value={key} onChange={(e) => { setKey(e.target.value); setMsg(""); }} aria-label="選擇業務">
            {drafts.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}
          </select>
        )}
        <button className="btn-secondary" onClick={copy}><Copy size={14} />複製文字</button>
        <button className="btn-secondary" onClick={download}><Download size={14} />下載 Markdown</button>
        <button className="btn-ghost" onClick={() => setTexts((t) => ({ ...t, [key]: cur.text }))}>還原底稿</button>
        {msg && <span className="text-xs text-emerald-600">{msg}</span>}
      </div>
      <textarea className="input h-[28rem] font-mono text-[13px] leading-relaxed" value={text} onChange={(e) => setTexts((t) => ({ ...t, [key]: e.target.value }))} />
      <p className="text-xs text-slate-400">底稿可直接編輯；編輯內容僅存在於此頁面，離開後會重新由系統產生。</p>
    </div>
  );
}
