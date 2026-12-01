import "server-only";
import { cookies, headers } from "next/headers";
import { COOKIES, cookieOptions, signPre, verifyPre, type Realm } from "@/lib/auth";
import { trustProxy } from "@/lib/security/config";

export async function setSessionCookie(realm: Realm, token: string) {
  const c = await cookies();
  c.set(COOKIES[realm].session, token, cookieOptions(realm));
  c.delete({ name: COOKIES[realm].pre, path: cookieOptions(realm).path });
}
export async function setPreCookie(realm: Realm, userId: string) {
  (await cookies()).set(COOKIES[realm].pre, await signPre(userId, realm), cookieOptions(realm, 600));
}
export async function readPre(realm: Realm): Promise<string | null> {
  return verifyPre((await cookies()).get(COOKIES[realm].pre)?.value, realm);
}
export async function clearAuthCookies(realm: Realm) {
  const c = await cookies();
  const path = cookieOptions(realm).path;
  c.delete({ name: COOKIES[realm].session, path });
  c.delete({ name: COOKIES[realm].pre, path });
}
export async function readSessionToken(realm: Realm): Promise<string | undefined> {
  return (await cookies()).get(COOKIES[realm].session)?.value;
}

/** 用於頻率限制的來源 IP；僅在 TRUST_PROXY=true 時採用 X-Forwarded-For（否則可被偽造） */
export async function clientIp(): Promise<string> {
  if (!trustProxy()) return "local";
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}
