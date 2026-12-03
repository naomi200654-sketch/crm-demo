import { demoMode, IDLE_TIMEOUT_MS, showDemoAccounts } from "@/lib/security/config";
import { redirect } from "next/navigation";
import { getPortalBrand, getPartnerSessionIfAny } from "@/lib/partner/tenant";
import { prisma } from "@/lib/prisma";
import AuthFlow from "@/components/auth/AuthFlow";
import { partnerLoginAction } from "./actions";
import { safeColor } from "@/lib/partner/brand";

export const dynamic = "force-dynamic";

export default async function PartnerLogin({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ reason?: string }> }) {
  const { code } = await params;
  const { reason } = await searchParams;
  const brand = await getPortalBrand(code); // 不存在的代碼 → 404
  const s = await getPartnerSessionIfAny();
  if (s?.distributorId) {
    const d = await prisma.distributor.findUnique({ where: { id: s.distributorId }, select: { portalSlug: true } });
    if (d?.portalSlug === code) redirect(`/partner/${code}`);
  }
  const accent = safeColor(brand.brandColor);
  const demoUser = showDemoAccounts() ? await prisma.user.findFirst({ where: { role: "DISTRIBUTOR", username: { startsWith: "demo." }, distributor: { portalSlug: code } }, select: { username: true } }) : null;
  const isDemo = demoMode();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 to-brand-50 p-4">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 h-1 w-16 rounded" style={{ backgroundColor: accent }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {brand.logo && <img src={brand.logo} alt="" className="mx-auto mb-3 h-14 object-contain" />}
        <h1 className="text-xl font-bold text-slate-800">{brand.name}</h1>
        <p className="mt-1 text-sm text-slate-500">業務 CRM 示範站．代理商入口</p>
      </div>
      {reason === "idle" && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">閒置超過 {IDLE_TIMEOUT_MS / 60000} 分鐘，已自動登出。</p>}
      <div className="w-full max-w-md">
        <AuthFlow
          action={partnerLoginAction.bind(null, code)} identifierLabel="帳號"
          demo={demoUser?.username ? [{ id: demoUser.username, label: "示範代理商帳號", role: isDemo ? "示範・免 MFA" : "需 MFA", password: "Partner#Demo2026" }] : undefined}
        />
        <p className="mt-3 text-center text-xs text-slate-400">
          {isDemo ? "示範站已關閉兩步驟驗證；正式站代理商一律需要 TOTP" : "代理商帳號一律需要兩步驟驗證（TOTP）。"}
        </p>
        <p className="mt-3 text-center">
          <a href="/guide?role=partner&view=partner" className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-cm-blue shadow-sm ring-1 ring-cm-mist hover:ring-cm-sky focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cm-blue">📘 第一次使用？看小驊操作手冊</a>
        </p>
      </div>
    </main>
  );
}
