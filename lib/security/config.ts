/** 資安參數（集中管理，可透過環境變數覆寫並限制安全範圍） */

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export type SecurityParams = {
  idleMinutes: number;
  idleWarnMinutes: number;
  sessionAbsoluteHours: number;
  lockThreshold: number;
  lockMinutes: number;
  idleTimeoutMs: number;
  idleWarnMs: number;
  sessionAbsoluteMs: number;
  lockMs: number;
};

/** 依環境變數計算並夾限安全參數（超出範圍或非整數時退回預設值） */
export function resolveSecurityConfig(
  env: Record<string, string | undefined> = process.env,
): SecurityParams {
  const idleMinutes = parseBoundedInt(env.SESSION_IDLE_MINUTES, 30, 5, 240);
  const idleWarnMinutes = Math.max(1, idleMinutes - 5);
  const sessionAbsoluteHours = parseBoundedInt(env.SESSION_ABSOLUTE_HOURS, 12, 1, 24);
  const lockThreshold = parseBoundedInt(env.LOGIN_LOCK_THRESHOLD, 5, 3, 10);
  const lockMinutes = parseBoundedInt(env.LOGIN_LOCK_MINUTES, 15, 5, 1440);

  return {
    idleMinutes,
    idleWarnMinutes,
    sessionAbsoluteHours,
    lockThreshold,
    lockMinutes,
    idleTimeoutMs: idleMinutes * 60 * 1000,
    idleWarnMs: idleWarnMinutes * 60 * 1000,
    sessionAbsoluteMs: sessionAbsoluteHours * 60 * 60 * 1000,
    lockMs: lockMinutes * 60 * 1000,
  };
}

const current = resolveSecurityConfig();

export const IDLE_TIMEOUT_MS = current.idleTimeoutMs; // 伺服器端閒置逾時
export const IDLE_WARN_MS = current.idleWarnMs; // 前端提示（閒置時間減 5 分鐘，最少 1 分鐘）
export const SESSION_ABSOLUTE_MS = current.sessionAbsoluteMs; // session 絕對期限
export const LOCK_THRESHOLD = current.lockThreshold; // 連續失敗次數
export const LOCK_MS = current.lockMs; // 鎖定時間
export const TOUCH_INTERVAL_MS = 30 * 1000; // 最後活動時間寫回間隔（避免每個請求都寫入）

/** 示範模式（純虛構資料示範站）：關閉 MFA 強制、登入鎖定與帳號／安全變更 */
export const demoMode = () => process.env.DEMO_MODE === "true";
export const DEMO_MODE_SECURITY_MSG = "示範站不開放變更帳號與安全設定（資料每日自動重置）";

/** MFA_REQUIRED=true：所有內部使用者必須綁定 MFA 才能使用系統（代理商不受此開關影響，一律強制）；示範模式回傳 false */
export const mfaRequired = () => !demoMode() && process.env.MFA_REQUIRED === "true";
export const cookieSecure = () => process.env.COOKIE_SECURE === "true";
/** 只有部署在可信任反向代理後方才信任 X-Forwarded-For */
export const trustProxy = () => process.env.TRUST_PROXY === "true";
export const showDemoAccounts = () => process.env.SHOW_DEMO_ACCOUNTS !== "false";
