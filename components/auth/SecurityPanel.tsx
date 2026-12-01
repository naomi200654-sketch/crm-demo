"use client";

import { useState, useTransition } from "react";

type Err = { error: string };
type Props = {
  mfaEnabled: boolean;
  required?: boolean;
  mustChange?: boolean;
  begin: () => Promise<{ secret: string; qr: string } | Err>;
  confirm: (code: string) => Promise<{ codes: string[] } | Err>;
  regen: (code: string) => Promise<{ codes: string[] } | Err>;
  changePw: (current: string, next: string) => Promise<{ ok: true } | Err>;
  passwordHint: string;
  onDone?: string;
};

/** 帳號安全設定：MFA 綁定 / 備用碼 / 變更密碼（內部與代理商共用，邏輯都在伺服器端） */
export default function SecurityPanel({ mfaEnabled, required, mustChange, begin, confirm, regen, changePw, passwordHint, onDone }: Props) {
  const [enabled, setEnabled] = useState(mfaEnabled);
  const [enroll, setEnroll] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const say = (ok: boolean, text: string) => setMsg({ ok, text });

  return (
    <div className="space-y-4">
      {mustChange && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          請先設定新密碼才能使用系統
        </div>
      )}
      {msg && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <section className="card space-y-3 p-5">
        <h2 className="card-title">兩步驟驗證（TOTP）</h2>
        {codes ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">請妥善保存這 10 組一次性備用碼。<b>離開此畫面後不再顯示。</b></p>
            <ul className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <button className="btn-primary" onClick={() => { setCodes(null); if (onDone) window.location.assign(onDone); }}>我已保存</button>
          </div>
        ) : enabled ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const code = String(new FormData(e.currentTarget).get("code") ?? "");
              start(async () => {
                const r = await regen(code);
                if ("error" in r) say(false, r.error); else { setCodes(r.codes); say(true, "已重新產生備用碼，舊備用碼全部失效"); }
              });
            }}
          >
            <p className="text-sm text-green-700">已啟用。如需更換手機，請洽管理者/負責業務重設 MFA。</p>
            <label className="label" htmlFor="regen-code">重新產生備用碼（輸入目前的 6 位數碼）</label>
            <div className="flex gap-2">
              <input id="regen-code" name="code" required pattern="\d{6}" maxLength={6} inputMode="numeric" autoComplete="one-time-code" className="input max-w-40 tracking-widest" />
              <button className="btn-secondary" disabled={pending}>產生</button>
            </div>
          </form>
        ) : enroll ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const code = String(new FormData(e.currentTarget).get("code") ?? "");
              start(async () => {
                const r = await confirm(code);
                if ("error" in r) say(false, r.error); else { setEnabled(true); setEnroll(null); setCodes(r.codes); say(true, "兩步驟驗證已啟用"); }
              });
            }}
          >
            <p className="text-sm text-slate-700">請用驗證器 App 掃描 QR（本機產生，不經外部服務）：</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={enroll.qr} alt="TOTP QR Code" width={220} height={220} className="rounded border border-slate-200" />
            <p className="text-xs text-slate-500">手動金鑰：<span className="select-all break-all font-mono text-slate-800">{enroll.secret}</span></p>
            <div className="flex gap-2">
              <input name="code" required pattern="\d{6}" maxLength={6} inputMode="numeric" autoComplete="one-time-code" className="input max-w-40 tracking-widest" placeholder="6 位數碼" />
              <button className="btn-primary" disabled={pending}>啟用</button>
            </div>
          </form>
        ) : (
          <div className="space-y-2">
            <p className={`text-sm ${required ? "font-medium text-red-700" : "text-amber-700"}`}>{required ? "管理者要求所有使用者必須綁定兩步驟驗證才能使用系統。" : "尚未啟用兩步驟驗證，建議立即啟用。"}</p>
            <button className="btn-primary" disabled={pending} onClick={() => start(async () => { const r = await begin(); if ("error" in r) say(false, r.error); else setEnroll(r); })}>開始綁定</button>
          </div>
        )}
      </section>

      <section className="card p-5">
        <h2 className="card-title mb-3">變更密碼</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            start(async () => {
              const r = await changePw(String(fd.get("current") ?? ""), String(fd.get("next") ?? ""));
              if ("error" in r) say(false, r.error);
              else {
                say(true, "密碼已變更，其他裝置已登出");
                form.reset();
                if (mustChange && onDone) window.location.assign(onDone);
              }
            });
          }}
        >
          <div><label className="label" htmlFor="cur">目前密碼</label><input id="cur" name="current" type="password" required autoComplete="current-password" className="input max-w-sm" /></div>
          <div><label className="label" htmlFor="nxt">新密碼</label><input id="nxt" name="next" type="password" required autoComplete="new-password" className="input max-w-sm" maxLength={72} /><p className="mt-1 text-[11px] text-slate-400">{passwordHint}</p></div>
          <button className="btn-primary" disabled={pending}>變更密碼</button>
        </form>
      </section>
    </div>
  );
}
