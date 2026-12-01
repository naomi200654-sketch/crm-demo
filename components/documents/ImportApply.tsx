"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/components/ui";

export function ImportApply({ action, dir, map, ready }: { action: (fd: FormData) => Promise<ActionResult>; dir: string; map: string; ready: number }) {
  const [res, setRes] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-2" action={(fd) => start(async () => setRes(await action(fd)))}>
      <input type="hidden" name="dir" value={dir} /><input type="hidden" name="map" value={map} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required /> 我已檢視預覽，確認匯入 {ready} 份可匯入的檔案（此動作會寫入資料庫並複製檔案到 storage）</label>
      <button className="btn-danger" disabled={pending || ready === 0}>{pending ? "匯入中…" : "確認匯入"}</button>
      {res && (res.ok ? <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{res.message}</p> : <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{res.error}</p>)}
    </form>
  );
}
