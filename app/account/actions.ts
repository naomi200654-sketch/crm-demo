"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { beginEnroll, changePassword, confirmEnroll, regenerateBackupCodes } from "@/lib/authn/login";
import { clientIp, readSessionToken } from "@/lib/authn/cookies";
import { destroySession } from "@/lib/authn/sessions";
import { clearAuthCookies } from "@/lib/authn/cookies";
import { DEMO_MODE_SECURITY_MSG, demoMode } from "@/lib/security/config";

async function me() {
  const s = await getSession(); // 不強制 MFA：未綁定者必須能進來綁定
  if (!s) redirect("/login");
  return s;
}

export async function beginMfa() {
  const s = await me();
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  return beginEnroll(s.userId, "INTERNAL");
}
export async function confirmMfa(code: string) {
  const s = await me();
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  const r = await confirmEnroll({ realm: "INTERNAL", userId: s.userId, code: String(code).slice(0, 10), ip: await clientIp(), fromLogin: false });
  return "error" in r ? { error: r.error } : { codes: r.codes };
}
export async function regenCodes(code: string) {
  const s = await me();
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  return regenerateBackupCodes(s.userId, String(code).slice(0, 10));
}
export async function changePw(current: string, next: string) {
  const s = await me();
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  return changePassword(s.userId, String(current).slice(0, 200), String(next).slice(0, 200), s.sid);
}
/** 閒置自動登出 */
export async function idleLogout() {
  await destroySession(await readSessionToken("INTERNAL"), "INTERNAL");
  await clearAuthCookies("INTERNAL");
  redirect("/login?reason=idle");
}
