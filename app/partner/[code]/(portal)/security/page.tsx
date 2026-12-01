import { requirePartner } from "@/lib/partner/tenant";
import SecurityPanel from "@/components/auth/SecurityPanel";
import { demoMode } from "@/lib/security/config";
import { partnerBeginMfa, partnerChangePw, partnerConfirmMfa, partnerRegen } from "../actions";

export const dynamic = "force-dynamic";

export default async function PartnerSecurity({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code, { allowMustChange: true });
  const mustChange = Boolean(p.mustChangePassword);
  if (demoMode())
    return (
      <div className="max-w-xl space-y-4">
        <h1 className="text-xl font-bold text-slate-800">帳號安全</h1>
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">示範站不開放變更密碼與兩步驟驗證（資料每日自動重置）。正式站代理商帳號一律需要 TOTP 兩步驟驗證。</p>
      </div>
    );
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-bold text-slate-800">帳號安全</h1>
      <SecurityPanel
        mfaEnabled
        mustChange={mustChange}
        begin={partnerBeginMfa.bind(null, code)} confirm={partnerConfirmMfa.bind(null, code)} regen={partnerRegen.bind(null, code)} changePw={partnerChangePw.bind(null, code)}
        passwordHint="至少 12 碼；大寫、小寫、數字、符號至少三類；不可包含帳號名稱"
        onDone={mustChange ? `/partner/${code}` : undefined}
      />
    </div>
  );
}
