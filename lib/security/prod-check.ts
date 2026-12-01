/** 不依賴 node:path（instrumentation 也會被打包到 Edge），POSIX 或 Windows 絕對路徑皆可 */
const isAbsolutePath = (p: string) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);

export type ProdCheckLevel = "error" | "warn";

export type ProdCheckItem = {
  key: string;
  label: string;
  ok: boolean;
  level: ProdCheckLevel;
  hint: string;
};

/** 與 .env.example 同步的預設佔位字串，正式環境絕不可沿用 */
export const EXAMPLE_AUTH_SECRET = "change-me-to-a-long-random-string";

function isHttpsOrigin(raw: string): boolean {
  if (!raw.startsWith("https://")) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && Boolean(u.hostname) && u.origin === raw;
  } catch {
    return false;
  }
}

function hasPublicSegment(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  return segments.some((seg) => seg.toLowerCase() === "public");
}

function isSafeSqliteUrl(url: string | undefined): boolean {
  const raw = (url ?? "").trim();
  if (!raw.startsWith("file:")) return false;
  const filePart = raw.slice("file:".length).split("?")[0] ?? "";
  if (!filePart) return false;
  return !hasPublicSegment(filePart);
}

function isSafeStorageDir(dir: string | undefined): boolean {
  const raw = (dir ?? "").trim();
  if (!raw || !isAbsolutePath(raw)) return false;
  return !hasPublicSegment(raw);
}

/**
 * 檢查正式環境設定（純函式，絕不回傳任何秘密或環境變數實際值）。
 */
export function checkProductionConfig(
  env: Record<string, string | undefined> = process.env,
): ProdCheckItem[] {
  const nodeEnvOk = env.NODE_ENV === "production";

  const authSecret = (env.AUTH_SECRET ?? "").trim();
  const authSecretOk = authSecret.length >= 32 && authSecret !== EXAMPLE_AUTH_SECRET;

  const cookieSecureOk = env.COOKIE_SECURE === "true";
  const mfaRequiredOk = env.MFA_REQUIRED === "true";
  const showDemoOff = env.SHOW_DEMO_ACCOUNTS === "false";

  const origins = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const originsOk = origins.length > 0 && origins.every(isHttpsOrigin);

  const trustProxyOn = env.TRUST_PROXY === "true";

  const storageDirOk = isSafeStorageDir(env.STORAGE_DIR);

  const databaseUrlOk = isSafeSqliteUrl(env.DATABASE_URL);

  const bcryptRaw = (env.BCRYPT_COST ?? "").trim();
  const bcryptParsed = bcryptRaw === "" ? 12 : Number(bcryptRaw);
  const bcryptOk = Number.isInteger(bcryptParsed) && bcryptParsed >= 12;

  return [
    {
      key: "NODE_ENV",
      label: "執行模式為 production",
      ok: nodeEnvOk,
      level: "error",
      hint: nodeEnvOk
        ? "目前為正式模式（production）。"
        : "請將 NODE_ENV 設為 production，以停用開發除錯行為並啟用正式快取。",
    },
    {
      key: "AUTH_SECRET",
      label: "簽章密鑰（AUTH_SECRET）強度",
      ok: authSecretOk,
      level: "error",
      hint: authSecretOk
        ? "已設定長度達 32 字元以上的自訂密鑰。"
        : "請設定至少 32 字元的隨機密鑰（可用 openssl rand -base64 48 產生），且不可使用 .env.example 預設值。",
    },
    {
      key: "COOKIE_SECURE",
      label: "Cookie 僅限 HTTPS 傳輸（COOKIE_SECURE）",
      ok: cookieSecureOk,
      level: "error",
      hint: cookieSecureOk
        ? "已啟用 Secure Cookie 與 HSTS。"
        : "正式環境必須設為 true，確保登入 Cookie 僅透過 HTTPS 傳輸。",
    },
    {
      key: "MFA_REQUIRED",
      label: "強制內部帳號啟用 MFA（MFA_REQUIRED）",
      ok: mfaRequiredOk,
      level: "error",
      hint: mfaRequiredOk
        ? "已強制所有內部與代理商帳號綁定兩步驟驗證。"
        : "正式上線請設為 true，強制所有使用者綁定 TOTP 兩步驟驗證。",
    },
    {
      key: "SHOW_DEMO_ACCOUNTS",
      label: "隱藏登入頁示範帳號提示（SHOW_DEMO_ACCOUNTS）",
      ok: showDemoOff,
      level: "error",
      hint: showDemoOff
        ? "已關閉登入頁示範帳號提示。"
        : "正式環境請明確設為 false，避免在登入頁面顯示範例帳號與預設密碼。",
    },
    {
      key: "ALLOWED_ORIGINS",
      label: "允許來源皆為 HTTPS（ALLOWED_ORIGINS）",
      ok: originsOk,
      level: "error",
      hint: originsOk
        ? "已設定 HTTPS 允許來源清單。"
        : "請設定正式網域且全數為 https:// 開頭（多個來源以逗號分隔，例如 https://crm.example.com）。",
    },
    {
      key: "TRUST_PROXY",
      label: "反向代理信任設定（TRUST_PROXY）",
      ok: !trustProxyOn,
      level: "warn",
      hint: trustProxyOn
        ? "已啟用 TRUST_PROXY：請務必確認應用程式僅透過受信任的反向代理（如 Nginx／Caddy）對外，且未直接暴露於公網。"
        : "未啟用 TRUST_PROXY；若部署於 Nginx／Caddy 等反向代理後方，請設為 true 並限制本機埠不對外開放。",
    },
    {
      key: "STORAGE_DIR",
      label: "上傳檔案儲存目錄（STORAGE_DIR）",
      ok: storageDirOk,
      level: "warn",
      hint: storageDirOk
        ? "已設定絕對路徑儲存目錄。"
        : "建議設定專案外的絕對路徑（例如 /var/lib/sales-crm/storage），且不可放在 public/ 之下。",
    },
    {
      key: "DATABASE_URL",
      label: "SQLite 資料庫路徑位置（DATABASE_URL）",
      ok: databaseUrlOk,
      level: "warn",
      hint: databaseUrlOk
        ? "資料庫使用 file: 路徑且未位於 public/ 目錄下。"
        : "請確認 DATABASE_URL 以 file: 開頭，且資料庫檔案位於專案外部或非 public/ 目錄，檔案權限設為 600。",
    },
    {
      key: "BCRYPT_COST",
      label: "密碼雜湊強度（BCRYPT_COST ≥ 12）",
      ok: bcryptOk,
      level: "warn",
      hint: bcryptOk
        ? "密碼雜湊強度符合建議值（≥ 12）。"
        : "建議將 BCRYPT_COST 設為 12 以上整數（預設 12），以維持足夠的密碼雜湊抗暴力破解強度。",
    },
  ];
}
