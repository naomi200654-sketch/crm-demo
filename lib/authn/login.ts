/**
 * 登入流程核心（與 Next 的 cookies/headers 無關，方便測試）：
 *  密碼 → （MFA 驗證 | MFA 綁定）→ 建立 session。
 * 內部帳號以 email 登入（role≠DISTRIBUTOR）；代理商帳號以 username 登入（role=DISTRIBUTOR，且必須屬於該入口的代理商）。
 * 連續失敗 5 次鎖定 15 分鐘；密碼與 MFA 的失敗共用同一計數；登入有頻率限制。
 */
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import type { Realm } from "@/lib/auth";
import { createSession, destroyUserSessions, pruneSessions } from "@/lib/authn/sessions";
import { DEMO_MODE_SECURITY_MSG, demoMode, LOCK_MS, LOCK_THRESHOLD, mfaRequired } from "@/lib/security/config";
import { checkPasswordPolicy, dummyHash, hashPassword, verifyPassword } from "@/lib/security/password";
import { LOGIN_LIMIT, takeToken } from "@/lib/security/rate-limit";
import { decryptSecret, encryptSecret, hashBackupCode, newBackupCodes, verifyBackupCode } from "@/lib/security/crypto";
import { enrollmentQr, newTotpSecret, verifyTotp } from "@/lib/security/totp";
import type { SessionUser } from "@/lib/scope";

export const GENERIC_FAIL = `帳號或密碼錯誤（連續失敗 ${LOCK_THRESHOLD} 次將暫時鎖定 ${LOCK_MS / 60000} 分鐘）`;
export type Outcome =
  | { status: "error"; error: string }
  | { status: "mfa"; userId: string }
  | { status: "enroll"; userId: string }
  | { status: "session"; userId: string; token: string; role: SessionUser["role"]; distributorId: string | null };

type U = NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>;

async function recordFailure(user: U, step: string, realm: Realm) {
  const failed = user.failedLogins + 1;
  const lock = failed >= LOCK_THRESHOLD;
  await prisma.user.update({ where: { id: user.id }, data: lock ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } : { failedLogins: failed } });
  await logAudit(user.id, "LOGIN_FAILED", "User", user.id, { step, realm, attempt: failed }, user.distributorId);
  if (lock) await logAudit(user.id, "ACCOUNT_LOCKED", "User", user.id, { minutes: LOCK_MS / 60000, realm }, user.distributorId);
}

const isLocked = (u: { lockedUntil: Date | null }) => !!u.lockedUntil && u.lockedUntil.getTime() > Date.now();

async function finalize(user: U, realm: Realm): Promise<Outcome> {
  await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  await pruneSessions();
  const token = await createSession(user.id, user.role as SessionUser["role"], realm);
  await logAudit(user.id, "LOGIN", "User", user.id, { realm, mfa: user.mfaEnabled }, user.distributorId);
  return { status: "session", userId: user.id, token, role: user.role as SessionUser["role"], distributorId: user.distributorId };
}

export async function passwordLogin(i: { realm: Realm; identifier: string; password: string; ip: string; slug?: string }): Promise<Outcome> {
  const id = i.identifier.trim().toLowerCase().slice(0, 120);
  if (!id || !i.password || i.password.length > 200) return { status: "error", error: "請輸入帳號與密碼" };
  if (!takeToken(`login:${i.ip}:${i.realm}:${id}`, LOGIN_LIMIT)) return { status: "error", error: "嘗試次數過多，請稍後再試" };

  const user = i.realm === "PARTNER"
    ? await prisma.user.findFirst({ where: { username: id, role: "DISTRIBUTOR", distributor: { portalSlug: i.slug ?? "__none__" } } })
    : await prisma.user.findFirst({ where: { email: id, role: { not: "DISTRIBUTOR" } } });
  const ok = await verifyPassword(i.password, user?.passwordHash ?? (await dummyHash()));
  if (!user) return { status: "error", error: GENERIC_FAIL };
  const isDemo = demoMode();
  if (!isDemo && isLocked(user)) return { status: "error", error: GENERIC_FAIL }; // 鎖定期間一律不洩漏狀態
  if (!ok) {
    if (!isDemo) await recordFailure(user, "password", i.realm);
    return { status: "error", error: GENERIC_FAIL };
  }
  if (!user.isActive) return { status: "error", error: "此帳號已停用，請洽管理者" };
  if (i.realm === "PARTNER") {
    const d = await prisma.distributor.findUnique({ where: { id: user.distributorId ?? "" }, select: { isActive: true } });
    if (!d?.isActive) return { status: "error", error: "此代理商入口已停用，請洽業務" };
  }
  if (user.mfaEnabled) return { status: "mfa", userId: user.id };
  if (!isDemo && (i.realm === "PARTNER" || mfaRequired() || user.mustChangePassword)) return { status: "enroll", userId: user.id }; // 代理商與首次強制改密碼帳號一律強制 MFA
  return finalize(user, i.realm);
}

/** 取得「已通過密碼驗證」的使用者（pre 憑證指向的人）並確認 realm 與狀態 */
async function preUser(userId: string, realm: Realm): Promise<U | null> {
  const u = await prisma.user.findUnique({ where: { id: userId } });
  if (!u || !u.isActive) return null;
  if (realm === "PARTNER" ? u.role !== "DISTRIBUTOR" : u.role === "DISTRIBUTOR") return null;
  return u;
}

export async function mfaLogin(i: { realm: Realm; userId: string; code: string; ip: string }): Promise<Outcome> {
  if (!takeToken(`mfa:${i.ip}:${i.userId}`, LOGIN_LIMIT)) return { status: "error", error: "嘗試次數過多，請稍後再試" };
  const user = await preUser(i.userId, i.realm);
  if (!user || !user.mfaEnabled || !user.mfaSecret) return { status: "error", error: "驗證已逾時，請重新登入" };
  if (isLocked(user)) return { status: "error", error: GENERIC_FAIL };
  const code = i.code.trim();
  if (/^\d{6}$/.test(code)) {
    const r = await verifyTotp(decryptSecret(user.mfaSecret), code, user.mfaLastStep ?? undefined);
    if (r.valid) {
      await prisma.user.update({ where: { id: user.id }, data: { mfaLastStep: r.timeStep } });
      return finalize(user, i.realm);
    }
  } else if (code.length >= 8) {
    const used = await useBackupCode(user.id, code);
    if (used) {
      await logAudit(user.id, "UPDATE", "User", user.id, { field: "backup_code_used" }, user.distributorId);
      return finalize(user, i.realm);
    }
  }
  await recordFailure(user, "mfa", i.realm);
  return { status: "error", error: "驗證碼錯誤" };
}

async function useBackupCode(userId: string, code: string): Promise<boolean> {
  const rows = await prisma.backupCode.findMany({ where: { userId, usedAt: null } });
  for (const r of rows) {
    if (await verifyBackupCode(code, r.codeHash)) {
      // 條件式更新：同一組備用碼不會被並發使用兩次
      const u = await prisma.backupCode.updateMany({ where: { id: r.id, usedAt: null }, data: { usedAt: new Date() } });
      return u.count === 1;
    }
  }
  return false;
}

/** 開始綁定：產生新密鑰（加密暫存）並回傳 QR 與手動金鑰 */
export async function beginEnroll(userId: string, realm: Realm): Promise<{ secret: string; qr: string } | { error: string }> {
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  const user = await preUser(userId, realm);
  if (!user) return { error: "驗證已逾時，請重新登入" };
  if (user.mfaEnabled) return { error: "此帳號已綁定 MFA；如需更換請洽管理者重設" };
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { mfaPendingSecret: encryptSecret(secret) } });
  return { secret, qr: await enrollmentQr(user.username ?? user.email, secret) };
}

/** 確認綁定：驗證一次 6 位數碼 → 啟用 MFA、產生 10 組備用碼（只回傳一次）。fromLogin 為真時一併建立 session */
export async function confirmEnroll(i: { realm: Realm; userId: string; code: string; ip: string; fromLogin: boolean }):
  Promise<{ error: string } | { codes: string[]; token?: string; role: SessionUser["role"]; distributorId: string | null }> {
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  if (!takeToken(`mfa:${i.ip}:${i.userId}`, LOGIN_LIMIT)) return { error: "嘗試次數過多，請稍後再試" };
  const user = await preUser(i.userId, i.realm);
  if (!user || user.mfaEnabled || !user.mfaPendingSecret) return { error: "綁定流程已逾時，請重新開始" };
  if (isLocked(user)) return { error: GENERIC_FAIL };
  const r = await verifyTotp(decryptSecret(user.mfaPendingSecret), i.code.trim());
  if (!r.valid) {
    await recordFailure(user, "enroll", i.realm);
    return { error: "驗證碼錯誤，請確認手機時間正確後重試" };
  }
  const codes = newBackupCodes(10);
  const hashes = await Promise.all(codes.map(hashBackupCode));
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true, mfaSecret: user.mfaPendingSecret, mfaPendingSecret: null, mfaLastStep: r.timeStep } }),
    prisma.backupCode.deleteMany({ where: { userId: user.id } }),
    prisma.backupCode.createMany({ data: hashes.map((codeHash) => ({ userId: user.id, codeHash })) }),
  ]);
  await logAudit(user.id, "MFA_ENABLE", "User", user.id, { realm: i.realm }, user.distributorId);
  if (!i.fromLogin) return { codes, role: user.role as SessionUser["role"], distributorId: user.distributorId };
  const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const out = await finalize(fresh, i.realm);
  if (out.status !== "session") return { error: "登入失敗" };
  return { codes, token: out.token, role: out.role, distributorId: out.distributorId };
}

/** 已登入者重新產生備用碼（需輸入目前的 6 位數碼） */
export async function regenerateBackupCodes(userId: string, code: string): Promise<{ error: string } | { codes: string[] }> {
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.mfaEnabled || !user.mfaSecret) return { error: "尚未綁定 MFA" };
  if (!takeToken(`mfa:regen:${userId}`, LOGIN_LIMIT)) return { error: "嘗試次數過多，請稍後再試" };
  const r = await verifyTotp(decryptSecret(user.mfaSecret), code.trim(), user.mfaLastStep ?? undefined);
  if (!r.valid) return { error: "驗證碼錯誤" };
  const codes = newBackupCodes(10);
  const hashes = await Promise.all(codes.map(hashBackupCode));
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { mfaLastStep: r.timeStep } }),
    prisma.backupCode.deleteMany({ where: { userId } }),
    prisma.backupCode.createMany({ data: hashes.map((codeHash) => ({ userId, codeHash })) }),
  ]);
  await logAudit(userId, "MFA_ENABLE", "User", userId, { action: "backup_codes_regenerated" }, user.distributorId);
  return { codes };
}

/** 管理者/負責業務重設某使用者 MFA：清除密鑰與備用碼、踢出所有 session；下次登入需重新綁定 */
export async function resetMfa(targetUserId: string, actorId: string) {
  if (demoMode()) throw new Error(DEMO_MODE_SECURITY_MSG);
  const t = await prisma.user.findUniqueOrThrow({ where: { id: targetUserId }, select: { id: true, distributorId: true } });
  await prisma.$transaction([
    prisma.user.update({ where: { id: t.id }, data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null, mfaLastStep: null, failedLogins: 0, lockedUntil: null } }),
    prisma.backupCode.deleteMany({ where: { userId: t.id } }),
  ]);
  await destroyUserSessions(t.id);
  await logAudit(actorId, "MFA_RESET", "User", t.id, { by: actorId }, t.distributorId);
}

/** 變更密碼：驗證目前密碼 + 密碼政策；成功後清除 mustChangePassword 並踢出其他 session */
export async function changePassword(userId: string, current: string, next: string, keepSid?: string): Promise<{ error: string } | { ok: true }> {
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return { error: "使用者不存在" };
  if (!takeToken(`pw:${userId}`, LOGIN_LIMIT)) return { error: "嘗試次數過多，請稍後再試" };
  if (!(await verifyPassword(current, user.passwordHash))) return { error: "目前密碼不正確" };
  if (current === next) return { error: "新密碼不可與目前密碼相同" };
  const bad = checkPasswordPolicy(next, user);
  if (bad) return { error: bad };
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
  await destroyUserSessions(userId, keepSid);
  await logAudit(userId, "PASSWORD_CHANGE", "User", userId, undefined, user.distributorId);
  return { ok: true };
}
