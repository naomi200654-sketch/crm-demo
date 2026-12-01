import { prisma } from "@/lib/prisma";
import { signSession, verifySession, type Realm } from "@/lib/auth";
import { IDLE_TIMEOUT_MS, SESSION_ABSOLUTE_MS, TOUCH_INTERVAL_MS } from "@/lib/security/config";
import type { SessionUser } from "@/lib/scope";

/** 建立伺服器端 session（含最後活動時間）並簽發 JWT */
export async function createSession(userId: string, role: SessionUser["role"], realm: Realm, now = new Date()): Promise<string> {
  const s = await prisma.session.create({
    data: { userId, realm, createdAt: now, lastActiveAt: now, expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS) },
    select: { id: true },
  });
  return signSession({ sid: s.id, userId, role, realm });
}

/**
 * 驗證 token → 檢查 session 列（閒置 30 分鐘、絕對期限）→ 重新載入使用者（停用即失效、角色即時生效）。
 * 通過時更新最後活動時間。
 */
export async function loadSession(token: string | undefined, realm: Realm, now = new Date()): Promise<(SessionUser & { sid: string; username: string | null }) | null> {
  const p = await verifySession(token, realm);
  if (!p) return null;
  const row = await prisma.session.findUnique({ where: { id: p.sid } });
  if (!row || row.userId !== p.userId || row.realm !== realm) return null;
  if (now.getTime() - row.lastActiveAt.getTime() > IDLE_TIMEOUT_MS || now > row.expiresAt) {
    await prisma.session.deleteMany({ where: { id: row.id } });
    return null;
  }
  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  const roleOk = user && (realm === "PARTNER" ? user.role === "DISTRIBUTOR" && !!user.distributorId : user.role !== "DISTRIBUTOR");
  if (!user || !user.isActive || !roleOk) {
    await prisma.session.deleteMany({ where: { id: row.id } });
    return null;
  }
  if (now.getTime() - row.lastActiveAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.session.update({ where: { id: row.id }, data: { lastActiveAt: now } });
  }
  return {
    sid: row.id,
    userId: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    role: user.role as SessionUser["role"],
    region: user.region as SessionUser["region"],
    isDivisionHead: user.isDivisionHead,
    distributorId: user.distributorId,
    mfaEnabled: user.mfaEnabled,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function destroySession(token: string | undefined, realm: Realm) {
  const p = await verifySession(token, realm);
  if (p) await prisma.session.deleteMany({ where: { id: p.sid } });
}

/** 停用帳號、重設密碼/MFA 時呼叫：立即踢出所有登入中的 session（可保留目前這個） */
export async function destroyUserSessions(userId: string, exceptSid?: string) {
  await prisma.session.deleteMany({ where: { userId, ...(exceptSid ? { id: { not: exceptSid } } : {}) } });
}

/** 清掉過期 session（登入時順手清） */
export async function pruneSessions(now = new Date()) {
  await prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { lastActiveAt: { lt: new Date(now.getTime() - IDLE_TIMEOUT_MS) } }] } });
}
