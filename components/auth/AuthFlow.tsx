"use client";

import { useActionState, useState } from "react";
import type { FlowState } from "@/lib/authn/flow-actions";

type Props = {
  action: (prev: FlowState, fd: FormData) => Promise<FlowState>;
  identifierLabel: string;
  identifierType?: string;
  from?: string;
  accent?: string;
  demo?: { id: string; label: string; role: string; password: string }[];
};

/** 登入多步驟表單：密碼 → MFA 驗證 / 首次綁定（QR 本機產生）→ 備用碼 */
export default function AuthFlow({ action, identifierLabel, identifierType = "text", from = "", accent, demo }: Props) {
  const [state, formAction, pending] = useActionState(action, { step: "password" } as FlowState);
  const [pw, setPw] = useState("");
  const [id, setId] = useState("");
  const btn = accent ? { style: { backgroundColor: accent, borderColor: accent } } : {};

  if (state.step === "codes") {
    return (
      <div className="card space-y-4 p-6">
        <h2 className="text-base font-semibold text-slate-800">兩步驟驗證已啟用</h2>
        <p className="text-sm text-slate-600">請妥善保存下列 10 組一次性備用碼（手機遺失時使用，每組只能用一次）。<b>離開此畫面後將不再顯示。</b></p>
        <ul className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 font-mono text-sm">
          {state.codes?.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <button type="button" className="btn-primary w-full py-2" {...btn} onClick={() => window.location.assign(state.next ?? "/")}>我已保存，進入系統</button>
      </div>
    );
  }

  return (
    <form action={formAction} className="card space-y-4 p-6">
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="step" value={state.step} />
      {state.step === "password" && (
        <>
          <div>
            <label className="label" htmlFor="identifier">{identifierLabel}</label>
            <input id="identifier" name="identifier" type={identifierType} required autoComplete="username" className="input" value={id} onChange={(e) => setId(e.target.value)} maxLength={120} />
          </div>
          <div>
            <label className="label" htmlFor="password">密碼</label>
            <input id="password" name="password" type="password" required autoComplete="current-password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} maxLength={200} />
          </div>
        </>
      )}
      {state.step === "mfa" && (
        <div>
          <p className="mb-3 text-sm text-slate-600">請輸入驗證器 App 顯示的 6 位數碼；手機不在身邊時可改輸入一組備用碼。</p>
          <label className="label" htmlFor="code">驗證碼 / 備用碼</label>
          <input id="code" name="code" required autoFocus autoComplete="one-time-code" inputMode="text" className="input tracking-widest" maxLength={16} />
        </div>
      )}
      {state.step === "enroll" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">首次登入需綁定兩步驟驗證（TOTP）。請用 Google Authenticator、Microsoft Authenticator 等 App 掃描：</p>
          {state.qr && /* eslint-disable-next-line @next/next/no-img-element */ <img src={state.qr} alt="TOTP QR Code" width={220} height={220} className="mx-auto rounded border border-slate-200" />}
          <p className="text-xs text-slate-500">無法掃描時請手動輸入金鑰：<span className="select-all break-all font-mono text-slate-800">{state.secret}</span></p>
          <div>
            <label className="label" htmlFor="code">輸入 App 顯示的 6 位數碼以完成綁定</label>
            <input id="code" name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="\d{6}" maxLength={6} className="input tracking-widest" />
          </div>
        </div>
      )}
      {state.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button type="submit" disabled={pending} className="btn-primary w-full py-2" {...btn}>
        {pending ? "處理中…" : state.step === "password" ? "登入" : state.step === "mfa" ? "驗證" : "啟用並登入"}
      </button>
      {state.step === "password" && demo && demo.length > 0 && (
        <div className="border-t border-slate-100 pt-3">
          <p className="card-title mb-1">示範帳號</p>
          <p className="mb-2 text-xs text-amber-600">範例資料，公司與人名皆為虛構。點選自動填入。</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {demo.map((d) => (
              <li key={d.id}>
                <button type="button" className="flex w-full items-center justify-between py-1.5 text-left hover:bg-slate-50" onClick={() => { setId(d.id); setPw(d.password); }}>
                  <span><span className="font-mono text-xs text-brand-700">{d.id}</span> <span className="text-slate-500">{d.label}</span></span>
                  <span className="text-xs text-slate-400">{d.role}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
