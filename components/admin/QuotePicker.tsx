"use client";

import { useId, useState } from "react";

/** 內部審核頁：報價單號下拉選擇；清單沒有時切換為手動輸入（只有手動模式才送出手動值） */
export default function QuotePicker({ current, options }: { current: string | null; options: { id: string; quoteNo: string; label: string }[] }) {
  const id = useId();
  const has = options.some((o) => o.quoteNo === current);
  const [manual, setManual] = useState(false);
  return (
    <div className="space-y-2">
      <label className="label" htmlFor={`${id}-sel`}>選擇報價單（同料號、有效中；同客戶排前面）</label>
      <select id={`${id}-sel`} name={manual ? undefined : "quoteNo"} disabled={manual} className="input" defaultValue={current ?? ""}>
        <option value="">（不指定／清除）</option>
        {current && !has && <option value={current}>{current}（目前）</option>}
        {options.map((q) => <option key={q.id} value={q.quoteNo}>{q.label}</option>)}
      </select>
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> 清單沒有，改為手動輸入
      </label>
      {manual && <input name="quoteNo" aria-label="手動輸入報價單號" className="input" maxLength={40} defaultValue={current ?? ""} placeholder="輸入報價單號（留空＝清除）" />}
    </div>
  );
}
