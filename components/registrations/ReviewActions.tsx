"use client";

import { useState, useTransition } from "react";
import { ActionButton, FormModal, type ActionResult } from "@/components/ui";

export function ApproveForm({ action, dup }: { action: (fd: FormData) => Promise<ActionResult>; dup: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-wrap items-center gap-2" action={(fd) => start(async () => { const r = await action(fd); setErr(r.ok ? null : r.error); })}>
      {dup && <label className="flex items-center gap-1 text-xs text-amber-800"><input type="checkbox" name="confirmed" /> 已確認歸屬與查重（非重複）</label>}
      <button className="btn-primary" disabled={pending}>{pending ? "處理中…" : "核准並建立客戶"}</button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </form>
  );
}

export function RejectModal({ action }: { action: (fd: FormData) => Promise<ActionResult> }) {
  return (
    <FormModal trigger="駁回" title="駁回報備" action={action} submitLabel="確認駁回" triggerClassName="btn-secondary">
      <p className="text-xs text-amber-700">理由會顯示給代理商，請勿寫入其他代理商或其他客戶的資訊。</p>
      <textarea name="reason" required minLength={2} maxLength={300} rows={3} className="input" placeholder="駁回理由（必填）" />
    </FormModal>
  );
}

export function OpeningReviewButtons({ approve, reject }: { approve: () => Promise<ActionResult>; reject: () => Promise<ActionResult> }) {
  return (<><ActionButton className="btn-primary" action={approve}>核准</ActionButton><ActionButton className="btn-secondary" confirmText="確定駁回？" action={reject}>駁回</ActionButton></>);
}
