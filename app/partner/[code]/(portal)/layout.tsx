import { IDLE_TIMEOUT_MS, IDLE_WARN_MS } from "@/lib/security/config";
import { requirePartner } from "@/lib/partner/tenant";
import PartnerShell from "@/components/partner/PartnerShell";
import { safeColor, safeLogo } from "@/lib/partner/brand";
import { partnerIdleLogout, partnerLogout } from "./actions";
import { countUnread } from "@/lib/notify";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ code: string }> }) {
  const { code } = await params;
  // allowMustChange：避免在 /security 頁無限導向；其餘各頁仍透過 requirePartner(code) 強制導向安全頁
  const p = await requirePartner(code, { allowMustChange: true }); // 未登入 → 登入頁；URL code 與 session 不符 → 404（並寫稽核）
  const unread = await countUnread(p.userId);
  return (
    <PartnerShell
      unread={unread}
      idle={{ warnMs: IDLE_WARN_MS, outMs: IDLE_TIMEOUT_MS }}
      code={code} name={p.distributor.name} accent={safeColor(p.distributor.brandColor)} logo={safeLogo(p.distributor.logo)} userName={p.userName} userKey={p.userId}
      mustChange={p.mustChangePassword}
      logout={partnerLogout.bind(null, code)} idleLogout={partnerIdleLogout.bind(null, code)}
    >
      {children}
    </PartnerShell>
  );
}
