import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { COOKIES } from "@/lib/auth";
import { loadSession } from "@/lib/authn/sessions";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { API_LIMIT, RateLimitError, takeToken } from "@/lib/security/rate-limit";
import { demoMode } from "@/lib/security/config";

/** 代理商入口的租戶情境：distributorId 只能來自 session，絕不採用 client 傳入值 */
export type PartnerCtx = { userId: string; distributorId: string };
export type PartnerPage = PartnerCtx & {
  code: string;
  userName: string;
  sid: string;
  mustChangePassword: boolean;
  distributor: { name: string; brandColor: string | null; logo: string | null };
};

export const SLUG_RE = /^[A-Za-z0-9_-]{1,40}$/;

const getPartnerSession = cache(async () => {
  const token = (await cookies()).get(COOKIES.PARTNER.session)?.value;
  const s = await loadSession(token, "PARTNER");
  if (!s) return null;
  if (!takeToken(`api:${demoMode() ? s.sid : s.userId}`, API_LIMIT)) throw new RateLimitError();
  return s;
});

/**
 * 所有 /partner 頁面、server action、API route 的唯一入口。
 * - 只接受代理商 cookie（內部帳號 cookie 一律無效）
 * - session 的代理商必須與 URL code（portalSlug）相符，否則 404 並寫 AuditLog
 * - MFA 未綁定者（理論上不會有 session）一律退回登入
 * - mustChangePassword 為真時導向 /partner/{code}/security?mustChange=1（allowMustChange 為真時例外，避免安全頁無限導向）
 */
export async function requirePartner(code: string, opts?: { allowMustChange?: boolean }): Promise<PartnerPage> {
  if (!SLUG_RE.test(code)) notFound();
  const s = await getPartnerSession();
  if (!s || !s.distributorId) redirect(`/partner/${code}/login`);
  const d = await prisma.distributor.findUnique({ where: { id: s.distributorId }, select: { id: true, name: true, portalSlug: true, brandColor: true, logo: true, isActive: true } });
  if (!d || !d.isActive) redirect(`/partner/${code}/login`);
  if (d.portalSlug !== code) {
    await logAudit(s.userId, "ACCESS_DENIED", "PartnerPortal", code.slice(0, 40), { reason: "url_code_mismatch", sessionDistributorId: s.distributorId }, s.distributorId);
    notFound();
  }
  const isDemo = demoMode();
  if (!isDemo && !s.mfaEnabled) redirect(`/partner/${code}/login`);
  if (!isDemo && !opts?.allowMustChange && s.mustChangePassword) redirect(`/partner/${code}/security?mustChange=1`);
  return {
    userId: s.userId,
    distributorId: s.distributorId,
    code,
    userName: s.name,
    sid: s.sid,
    mustChangePassword: !isDemo && Boolean(s.mustChangePassword),
    distributor: { name: d.name, brandColor: d.brandColor, logo: d.logo },
  };
}

/** 登入頁用：入口顯示資訊（名稱/品牌色/Logo）。代碼不存在或已停用 → 404 */
export async function getPortalBrand(code: string) {
  if (!SLUG_RE.test(code)) notFound();
  const d = await prisma.distributor.findFirst({ where: { portalSlug: code, isActive: true }, select: { name: true, brandColor: true, logo: true } });
  if (!d) notFound();
  return d;
}

export async function getPartnerSessionIfAny() {
  return getPartnerSession();
}
