import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIES } from "@/lib/auth";
import { loadSession } from "@/lib/authn/sessions";
import { isHead, type SessionUser } from "@/lib/scope";
import { demoMode, mfaRequired } from "@/lib/security/config";
import { API_LIMIT, RateLimitError, takeToken } from "@/lib/security/rate-limit";
import type { RegionFilter } from "@/lib/constants";

export const REGION_FILTER_COOKIE = "crm_region";

/**
 * 內部帳號 session：只讀內部 cookie（代理商 cookie 完全不被接受）。
 * 每次請求都檢查伺服器端 session（閒置 30 分鐘失效）並重新載入使用者（停用/角色變更即時生效）。
 * 同時套用一般 API/server action 頻率限制。
 */
export const getSession = cache(async (): Promise<(SessionUser & { sid: string }) | null> => {
  const token = (await cookies()).get(COOKIES.INTERNAL.session)?.value;
  const s = await loadSession(token, "INTERNAL");
  if (!s) return null;
  if (!takeToken(`api:${demoMode() ? s.sid : s.userId}`, API_LIMIT)) throw new RateLimitError();
  return s;
});

/** session 是否因強制改密碼或尚未綁定 MFA 而被阻擋使用系統 */
export function sessionBlocked(s: Pick<SessionUser, "mustChangePassword" | "mfaEnabled">): boolean {
  return (!demoMode() && Boolean(s.mustChangePassword)) || (mfaRequired() && !s.mfaEnabled);
}

/** 內部頁面 / server action 用 */
export async function requireSession(): Promise<SessionUser & { sid: string }> {
  const s = await getSession();
  if (!s) redirect("/login");
  // 一次性初始密碼／重設後強制改密碼（若尚未綁定 MFA 亦於安全頁完成）
  if (!demoMode() && s.mustChangePassword) redirect("/account/security?mustChange=1");
  // MFA_REQUIRED=true：未綁定者只能進安全設定頁
  if (mfaRequired() && !s.mfaEnabled) redirect("/account/security?required=1");
  return s;
}

export async function requireAdmin(): Promise<SessionUser> {
  const s = await requireSession();
  if (s.role !== "ADMIN") redirect("/dashboard");
  return s;
}

/** 處長（管理者或處長主管）：階段機率 */
export async function requireHead(): Promise<SessionUser> {
  const s = await requireSession();
  if (!isHead(s)) redirect("/dashboard");
  return s;
}

/** 區域篩選（僅作為檢視維度） */
export async function getRegionFilter(session?: SessionUser | null): Promise<RegionFilter> {
  const s = session ?? (await getSession());
  if (!s) return "ALL";
  const v = (await cookies()).get(REGION_FILTER_COOKIE)?.value;
  return v === "TW" || v === "CN" ? v : "ALL";
}
