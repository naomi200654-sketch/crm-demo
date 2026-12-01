/**
 * Next.js 15 啟動掛鉤：正式環境（Node.js runtime）啟動時檢查上線設定，
 * 只輸出未通過或警示項目的名稱與層級，絕不輸出任何環境變數值。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.DEMO_MODE === "true") {
    console.warn("[demo-mode] DEMO_MODE=true：MFA 強制、登入鎖定與帳號安全變更已關閉，僅限虛構資料示範站使用");
    return;
  }

  const { checkProductionConfig } = await import("@/lib/security/prod-check");
  const issues = checkProductionConfig(process.env).filter((item) => !item.ok);
  if (issues.length === 0) return;

  const summary = issues.map((item) => `${item.key}(${item.level})`).join(", ");
  console.warn(`[prod-check] 正式環境設定檢查有 ${issues.length} 項未通過或需確認：${summary}`);
}
