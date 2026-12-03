/** 代理商入口第一階段開放範圍（2026-12-02 會議）：文件／報告專區、SPO 頁先關閉（選單反灰）。設 PARTNER_DOCS_ENABLED=true 可重新開放文件區 */
export const partnerDocsEnabled = () => process.env.PARTNER_DOCS_ENABLED === "true";
export const PHASE1_DISABLED_MSG = "此功能第一階段暫未開放，如需提供文件請先以 Email 寄給負責業務。";

/** 每家代理商預設最多 5 個啟用中的入口帳號（2026-12-02 會議；可用 PARTNER_MAX_ACCOUNTS 調整） */
export const partnerMaxAccounts = () => Math.max(1, Number(process.env.PARTNER_MAX_ACCOUNTS ?? 5) || 5);
