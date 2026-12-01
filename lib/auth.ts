/** JWT 與 cookie 設定（Edge middleware 也會 import，因此只依賴 jose） */
import { SignJWT, jwtVerify } from "jose";
import { SESSION_ABSOLUTE_MS } from "@/lib/security/config";

export type Realm = "INTERNAL" | "PARTNER";
/** 內部帳號與代理商帳號：分開的 cookie 名稱 */
export const COOKIES = {
  INTERNAL: { session: "crm_session", pre: "crm_pre" },
  PARTNER: { session: "crm_partner_session", pre: "crm_partner_pre" },
} as const;

export interface SessionPayload {
  sid: string;
  userId: string;
  role: "ADMIN" | "MANAGER" | "REP" | "DISTRIBUTOR";
  realm: Realm;
}

function secretKey() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET 未設定或過短，請參考 .env.example");
  return new TextEncoder().encode(s);
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor((Date.now() + SESSION_ABSOLUTE_MS) / 1000))
    .sign(secretKey());
}

/** 驗章 + 確認 realm（內部 token 不能用在代理商入口，反之亦然） */
export async function verifySession(token: string | undefined, realm: Realm): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (typeof payload.userId !== "string" || typeof payload.sid !== "string" || payload.realm !== realm) return null;
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

/** 密碼驗證通過、尚未完成 MFA 的短效憑證（10 分鐘） */
export async function signPre(userId: string, realm: Realm): Promise<string> {
  return new SignJWT({ userId, realm, purpose: "pre" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(secretKey());
}
export async function verifyPre(token: string | undefined, realm: Realm): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (payload.purpose !== "pre" || payload.realm !== realm || typeof payload.userId !== "string") return null;
    return payload.userId;
  } catch {
    return null;
  }
}

export function cookieOptions(realm: Realm, maxAgeSec?: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE === "true",
    path: realm === "PARTNER" ? "/partner" : "/",
    ...(maxAgeSec ? { maxAge: maxAgeSec } : {}),
  };
}
