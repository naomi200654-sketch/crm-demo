"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Pencil, Plus, X } from "lucide-react";
import { ActionButton, Field, FormModal } from "@/components/ui";
import { issueOneTimePassword, resetPassword, resetUserMfa, saveUser, toggleUserActive, unlockUser } from "@/app/actions/admin";
import { REGION_LABEL, ROLE_LABEL } from "@/lib/constants";

export type UserDefaults = {
  id?: string;
  email?: string;
  name?: string;
  nameZh?: string | null;
  erpCode?: string | null;
  role?: string;
  region?: string;
  isDivisionHead?: boolean;
  distributorId?: string | null;
  isActive?: boolean;
};

function Fields({ d, creating }: { d: UserDefaults; creating: boolean }) {
  const [role, setRole] = useState(d.role ?? "REP");
  return (
    <>
      {d.id && <input type="hidden" name="id" value={d.id} />}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email *"><input name="email" type="email" className="input" defaultValue={d.email} required /></Field>
        <Field label="姓名 *"><input name="name" className="input" defaultValue={d.name} required maxLength={60} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="中文姓名"><input name="nameZh" className="input" defaultValue={d.nameZh ?? ""} maxLength={60} /></Field>
        <Field label="ERP 業務代號"><input name="erpCode" className="input" defaultValue={d.erpCode ?? ""} maxLength={40} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="角色 *">
          <select name="role" className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            {Object.entries(ROLE_LABEL).filter(([k]) => k !== "DISTRIBUTOR").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="區域（篩選維度）">
          <select name="region" className="input" defaultValue={d.region ?? "TW"}>
            {(["TW", "CN"] as const).map((r) => <option key={r} value={r}>{REGION_LABEL[r]}</option>)}
          </select>
        </Field>
      </div>
      {role === "MANAGER" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isDivisionHead" defaultChecked={d.isDivisionHead} /> 處長（可核准特價、調整階段機率）</label>}
      {creating && <Field label="初始密碼 *" hint="至少 10 碼，需含英文字母與數字；首次登入須強制變更密碼並綁定 MFA"><input name="password" type="password" className="input" minLength={10} autoComplete="new-password" required /></Field>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={d.isActive ?? true} /> 啟用</label>
    </>
  );
}

export function UserCreate() {
  return <FormModal trigger={<><Plus size={15} />新增使用者</>} triggerClassName="btn-primary" title="新增使用者" action={saveUser}><Fields d={{}} creating /></FormModal>;
}

export function UserEdit({ d }: { d: UserDefaults }) {
  return <FormModal trigger={<Pencil size={14} />} triggerClassName="btn-ghost !p-1.5" title="編輯使用者" action={saveUser}><Fields d={d} creating={false} /></FormModal>;
}

export function PasswordReset({ id, name }: { id: string; name: string }) {
  return (
    <FormModal trigger={<KeyRound size={14} />} triggerClassName="btn-ghost !p-1.5" title={`重設密碼：${name}`} action={resetPassword}>
      <input type="hidden" name="id" value={id} />
      <Field label="新密碼 *" hint="至少 10 碼，需含英文字母與數字；重設他人密碼時對方下次登入須強制改密碼"><input name="password" type="password" className="input" minLength={10} autoComplete="new-password" required /></Field>
      <Field label="您自己的目前密碼" hint="重設其他管理者（ADMIN）密碼時必填，作為二次確認"><input name="confirmPassword" type="password" className="input" autoComplete="current-password" /></Field>
    </FormModal>
  );
}

export function OneTimePasswordButton({ id, name, role }: { id: string; name: string; role: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmPw, setConfirmPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ password: string; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const close = () => {
    setOpen(false);
    setConfirmPw("");
    setError(null);
    setResult(null);
    setCopied(false);
  };

  const issue = () => {
    setError(null);
    start(async () => {
      const r = await issueOneTimePassword(id, confirmPw || undefined);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setResult({ password: r.password, email: r.email });
      setConfirmPw("");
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
      <button type="button" className="btn-ghost !px-1.5 text-xs" onClick={() => setOpen(true)}>
        產生一次性密碼
      </button>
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
                  <div className="text-xs text-slate-500">帳號（Email）：<span className="font-mono text-slate-800">{result.email}</span></div>
                  <div className="text-xs text-slate-500">登入網址：<span className="font-mono text-slate-800">/login</span></div>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded bg-white px-3 py-2 border border-slate-200">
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
                {role === "ADMIN" && (
                  <Field label="您自己的目前密碼 *" hint="重設其他管理者密碼需進行二次確認">
                    <input type="password" className="input" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="current-password" />
                  </Field>
                )}
                {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" className="btn-secondary" onClick={close}>取消</button>
                  <button type="button" className="btn-primary" disabled={pending || (role === "ADMIN" && !confirmPw)} onClick={issue}>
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

export function UserUnlock({ id, name }: { id: string; name: string }) {
  return (
    <ActionButton className="btn-ghost !px-1.5 text-xs text-amber-700" confirmText={`解除「${name}」的登入鎖定？`} action={unlockUser.bind(null, id)}>
      解除鎖定
    </ActionButton>
  );
}

export function UserActiveToggle({ id, name, isActive }: { id: string; name: string; isActive: boolean }) {
  return (
    <ActionButton
      className="btn-ghost !px-1.5 text-xs"
      confirmText={isActive ? `停用「${name}」？停用後將立即登出且無法登入。` : `重新啟用「${name}」？`}
      action={toggleUserActive.bind(null, id, !isActive)}
    >
      {isActive ? "停用" : "啟用"}
    </ActionButton>
  );
}

export function MfaReset({ id, name }: { id: string; name: string }) {
  return <ActionButton className="btn-ghost !px-1.5 text-xs" confirmText={`重設「${name}」的 MFA？對方下次登入需重新綁定。`} action={resetUserMfa.bind(null, id)}>重設 MFA</ActionButton>;
}
