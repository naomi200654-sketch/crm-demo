"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, X } from "lucide-react";
import { ActionButton, Field, FormModal } from "@/components/ui";
import { createPartnerUser, issuePartnerOneTimePassword, resetPartnerMfa, resetPartnerPassword, setPartnerUserActive, setPartnerUserRole } from "@/app/actions/partner-users";

export function CreatePartnerUserModal({ distributorId }: { distributorId: string }) {
  return (
    <FormModal trigger="新增入口帳號" title="新增代理商入口帳號" action={(fd) => createPartnerUser(distributorId, fd)} submitLabel="建立" triggerClassName="btn-primary">
      <div className="grid grid-cols-2 gap-3">
        <Field label="帳號 *" hint="小寫英數字與 . _ -"><input name="username" className="input font-mono" required maxLength={40} autoComplete="off" /></Field>
        <Field label="姓名 *"><input name="name" className="input" required maxLength={60} /></Field>
      </div>
      <Field label="Email *"><input name="email" type="email" className="input" required maxLength={120} /></Field>
      <Field label="角色 *" hint="下單人員送出的訂單需經代理商主管核准；主管送出的訂單直接送原廠。每家最多 5 個帳號">
        <select name="partnerRole" className="input" defaultValue="KEYER"><option value="KEYER">下單人員</option><option value="APPROVER">代理商主管（可核准訂單）</option></select>
      </Field>
      <Field label="初始密碼 *" hint="至少 12 碼；大寫/小寫/數字/符號至少三類；不可含帳號名稱。首次登入須強制變更密碼並綁定 MFA。">
        <input name="password" type="password" className="input" required maxLength={72} autoComplete="new-password" />
      </Field>
    </FormModal>
  );
}

function PartnerOneTimePasswordButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ password: string; username: string; portalSlug: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const close = () => {
    setOpen(false);
    setError(null);
    setResult(null);
    setCopied(false);
  };

  const issue = () => {
    setError(null);
    start(async () => {
      const r = await issuePartnerOneTimePassword(userId);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setResult({ password: r.password, username: r.username, portalSlug: r.portalSlug });
      router.refresh();
    });
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.alert("無法存取剪貼簿，請手動選取複製");
    }
  };

  return (
    <>
      <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>產生一次性密碼</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12">
          <div className="card w-full max-w-md space-y-4 p-5 whitespace-normal text-left">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-800">產生一次性密碼：{name}</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={close} aria-label="關閉"><X size={18} /></button>
            </div>

            {result ? (
              <div className="space-y-3">
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  此密碼只顯示一次，請以安全管道個別交付；對方首次登入需改密碼並綁定 MFA。
                </div>
                <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                  <div className="text-xs text-slate-500">帳號：<span className="font-mono text-slate-800">{result.username}</span></div>
                  {result.portalSlug && <div className="text-xs text-slate-500">登入網址：<span className="font-mono text-slate-800">/partner/{result.portalSlug}/login</span></div>}
                  <div className="mt-2 flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-3 py-2">
                    <span className="select-all font-mono text-base font-semibold text-slate-900">{result.password}</span>
                    <button type="button" className="btn-secondary btn-sm shrink-0" onClick={() => void copy()}>
                      {copied ? <><Check size={14} />已複製</> : <><Copy size={14} />複製</>}
                    </button>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="button" className="btn-primary" onClick={close}>我已保存並關閉</button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  將為「{name}」重設為 16 碼隨機一次性密碼，並解除鎖定、強制登出既有連線。對方下次登入必須重新設定密碼。
                </p>
                {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" className="btn-secondary" onClick={close}>取消</button>
                  <button type="button" className="btn-primary" disabled={pending} onClick={issue}>
                    {pending ? "產生中…" : "確認產生"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function PartnerUserActions({ userId, name, isActive, mfaEnabled, partnerRole }: { userId: string; name: string; isActive: boolean; mfaEnabled: boolean; partnerRole?: string }) {
  return (
    <>
      <ActionButton confirmText={partnerRole === "APPROVER" ? `把「${name}」改為下單人員？` : `把「${name}」改為代理商主管（可核准訂單）？`} action={setPartnerUserRole.bind(null, userId, partnerRole === "APPROVER" ? "KEYER" : "APPROVER")}>{partnerRole === "APPROVER" ? "改為下單人員" : "設為主管"}</ActionButton>
      <ActionButton confirmText={isActive ? `停用「${name}」？停用後立即登出且無法登入。` : `重新啟用「${name}」？`} action={setPartnerUserActive.bind(null, userId, !isActive)}>{isActive ? "停用" : "啟用"}</ActionButton>
      {mfaEnabled && <ActionButton confirmText={`重設「${name}」的 MFA？對方下次登入需重新綁定。`} action={resetPartnerMfa.bind(null, userId)}>重設 MFA</ActionButton>}
      <PartnerOneTimePasswordButton userId={userId} name={name} />
      <FormModal trigger="重設密碼" title={`重設密碼：${name}`} action={(fd) => resetPartnerPassword(userId, fd)} submitLabel="重設" triggerClassName="btn-ghost">
        <Field label="新密碼 *" hint="至少 12 碼；三類字元；不可含帳號名稱"><input name="password" type="password" className="input" required maxLength={72} autoComplete="new-password" /></Field>
      </FormModal>
    </>
  );
}
