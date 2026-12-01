"use client";

import { useState, useTransition } from "react";
import { updateStageProbabilities } from "@/app/actions/stages";

type S = { id: string; name: string; probability: number; isLost: boolean; isWon: boolean; color: string };

/** 僅機率可編輯（處長/管理者）；名稱與順序固定 */
export default function StageProbabilityForm({ stages }: { stages: S[] }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  function submit(fd: FormData) {
    setMsg(null);
    start(async () => {
      try {
        const r = await updateStageProbabilities(fd);
        setMsg(r.ok ? { ok: true, text: r.message ?? "已儲存" } : { ok: false, text: r.error });
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "發生未知錯誤" });
      }
    });
  }
  return (
    <form action={submit} className="card max-w-xl p-4">
      <table className="w-full">
        <thead><tr><th className="th">階段</th><th className="th">成功機率 (%)</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {stages.map((s) => (
            <tr key={s.id}>
              <td className="td"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.name}{s.isWon ? "（成功）" : s.isLost ? "（失敗，固定 0%）" : ""}</td>
              <td className="td"><input name={`p_${s.id}`} type="number" min={0} max={100} step={1} defaultValue={s.probability} className="input w-28" disabled={s.isLost} required={!s.isLost} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {msg && <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      <div className="mt-3 flex justify-end"><button className="btn-primary" disabled={pending}>{pending ? "儲存中…" : "儲存機率"}</button></div>
    </form>
  );
}
