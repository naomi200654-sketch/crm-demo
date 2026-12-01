import "server-only";
import { redirect } from "next/navigation";
import type { Realm } from "@/lib/auth";
import { beginEnroll, confirmEnroll, mfaLogin, passwordLogin, type Outcome } from "@/lib/authn/login";
import { clearAuthCookies, clientIp, readPre, readSessionToken, setPreCookie, setSessionCookie } from "@/lib/authn/cookies";
import { destroySession, loadSession } from "@/lib/authn/sessions";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/security/crypto";
import { enrollmentQr } from "@/lib/security/totp";

export type FlowState = {
  step: "password" | "mfa" | "enroll" | "codes";
  error?: string;
  qr?: string;
  secret?: string;
  codes?: string[];
  next?: string;
};

/**
 * 登入多步驟 server action 的共同實作（內部 /login 與代理商 /partner/[code]/login 共用）。
 * home：登入完成後要去的位置。
 */
export async function runLoginStep(realm: Realm, fd: FormData, o: { slug?: string; home: string }): Promise<FlowState> {
  const step = String(fd.get("step") ?? "password");
  const ip = await clientIp();

  const handle = async (out: Outcome): Promise<FlowState> => {
    if (out.status === "error") return { step: step === "password" ? "password" : step === "mfa" ? "mfa" : "enroll", error: out.error };
    if (out.status === "session") {
      await setSessionCookie(realm, out.token);
      redirect(o.home);
    }
    await setPreCookie(realm, out.userId);
    if (out.status === "mfa") return { step: "mfa" };
    const e = await beginEnroll(out.userId, realm);
    if ("error" in e) return { step: "password", error: e.error };
    return { step: "enroll", qr: e.qr, secret: e.secret };
  };

  if (step === "password") {
    return handle(await passwordLogin({ realm, identifier: String(fd.get("identifier") ?? ""), password: String(fd.get("password") ?? ""), ip, slug: o.slug }));
  }
  const userId = await readPre(realm);
  if (!userId) return { step: "password", error: "驗證已逾時，請重新登入" };
  if (step === "mfa") return handle(await mfaLogin({ realm, userId, code: String(fd.get("code") ?? ""), ip }));
  if (step === "enroll") {
    const r = await confirmEnroll({ realm, userId, code: String(fd.get("code") ?? ""), ip, fromLogin: true });
    if ("error" in r) {
      const e = await beginEnrollKeep(userId);
      return { step: "enroll", error: r.error, ...e };
    }
    await setSessionCookie(realm, r.token!);
    return { step: "codes", codes: r.codes, next: o.home };
  }
  return { step: "password" };
}

/** 驗證碼輸入錯誤時保留同一組密鑰/QR（不重新產生，避免使用者已掃描的 QR 失效） */
async function beginEnrollKeep(userId: string): Promise<{ qr?: string; secret?: string }> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { mfaPendingSecret: true, username: true, email: true } });
  if (!u?.mfaPendingSecret) return {};
  const secret = decryptSecret(u.mfaPendingSecret);
  return { secret, qr: await enrollmentQr(u.username ?? u.email, secret) };
}

export async function runLogout(realm: Realm, to: string): Promise<never> {
  const token = await readSessionToken(realm);
  const s = await loadSession(token, realm);
  if (s) await logAudit(s.userId, "LOGOUT", "User", s.userId, { realm }, s.distributorId);
  await destroySession(token, realm);
  await clearAuthCookies(realm);
  redirect(to);
}
