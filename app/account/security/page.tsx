import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession, sessionBlocked } from "@/lib/session";
import { demoMode, mfaRequired } from "@/lib/security/config";
import SecurityPanel from "@/components/auth/SecurityPanel";
import { beginMfa, changePw, confirmMfa, regenCodes } from "../actions";
import { logoutAction } from "@/app/login/actions";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const s = await getSession();
  if (!s) redirect("/login");
  const mustChange = !demoMode() && Boolean(s.mustChangePassword);
  const required = (mfaRequired() || mustChange) && !s.mfaEnabled;
  const blocked = sessionBlocked(s);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">帳號安全設定</h1>
        <div className="flex gap-2">
          {!blocked && <Link href="/dashboard" className="btn-secondary">返回系統</Link>}
          <form action={logoutAction}><button className="btn-secondary">登出</button></form>
        </div>
      </div>
      <p className="text-sm text-slate-500">{s.name}（{s.email}）</p>
      {demoMode() ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">示範站不開放變更密碼與兩步驟驗證（資料每日自動重置）。正式站會要求首次登入改密碼並綁定 TOTP 兩步驟驗證。</p>
      ) : (
      <SecurityPanel
        mfaEnabled={s.mfaEnabled}
        required={required}
        mustChange={mustChange}
        begin={beginMfa} confirm={confirmMfa} regen={regenCodes} changePw={changePw}
        passwordHint="至少 10 碼，需同時包含英文字母與數字"
        onDone={blocked ? "/dashboard" : undefined}
      />
      )}
    </main>
  );
}
