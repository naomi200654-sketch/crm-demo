"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import clsx from "clsx";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

/** 彈窗表單：開啟後送出 server action，成功自動關閉 */
export function FormModal({
  trigger, title, action, submitLabel = "儲存", children, triggerClassName = "btn-secondary", wide = false, defaultOpen = false,
}: {
  trigger: React.ReactNode;
  title: string;
  action: (fd: FormData) => Promise<ActionResult>;
  submitLabel?: string;
  children: React.ReactNode;
  triggerClassName?: string;
  wide?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      try {
        const r = await action(fd);
        if (r.ok) setOpen(false);
        else setError(r.error);
      } catch (e) {
        setError(e instanceof Error ? e.message : "發生未知錯誤");
      }
    });
  }

  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => { setError(null); setOpen(true); }}>{trigger}</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className={clsx("card w-full p-5", wide ? "max-w-2xl" : "max-w-lg")}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-800">{title}</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setOpen(false)} aria-label="關閉"><X size={18} /></button>
            </div>
            <form action={submit} className="space-y-3">
              {children}
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>取消</button>
                <button type="submit" className="btn-primary" disabled={pending}>{pending ? "處理中…" : submitLabel}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

/** 單一按鈕觸發 server action（可附確認訊息） */
export function ActionButton({
  action, children, className = "btn-ghost", confirmText, title,
}: {
  action: () => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
  confirmText?: string;
  title?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      title={title}
      onClick={() => {
        if (confirmText && !window.confirm(confirmText)) return;
        start(async () => {
          try {
            const r = await action();
            if (!r.ok) window.alert(r.error);
          } catch (e) {
            window.alert(e instanceof Error ? e.message : "發生未知錯誤");
          }
        });
      }}
    >
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}
