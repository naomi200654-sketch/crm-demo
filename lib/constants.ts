export const REGIONS = ["TW", "CN"] as const;
export type Region = (typeof REGIONS)[number];
export type RegionFilter = "ALL" | Region;
export const ROLES = ["ADMIN", "MANAGER", "REP", "DISTRIBUTOR"] as const;
export type Role = (typeof ROLES)[number];
export const INTERNAL_ROLES = ["ADMIN", "MANAGER", "REP"] as const;

export const REGION_LABEL: Record<string, string> = { TW: "台灣", CN: "中國大陸", ALL: "全部" };
export const ROLE_LABEL: Record<string, string> = { ADMIN: "管理者", MANAGER: "主管", REP: "業務", DISTRIBUTOR: "代理商" };
export const DATA_NOTICE = "目前為範例資料（虛構公司與數據），僅供系統展示";
export const COMPANY_NAME_NOTE = "（範例）";

export const TIERS = ["A", "B", "C"] as const;
export const CUSTOMER_STATUS_LABEL: Record<string, string> = {
  REGISTERED: "註冊", DEVELOPING: "開發中", ACTIVE: "合作中", PAUSED: "暫停",
};
export const CUSTOMER_STATUS_TONE = { REGISTERED: "gray", DEVELOPING: "blue", ACTIVE: "green", PAUSED: "amber" } as const;

export const PRODUCT_FAMILIES = ["Codec", "DSP", "Amplifier", "ADC", "DAC", "USB Audio", "Audio SoC"];
export const APPLICATIONS = ["TWS 耳機", "智慧音箱", "Soundbar", "車用音響", "筆電", "電競耳機", "會議系統", "專業音響", "USB 周邊", "其他"];
export const COMPETITORS = ["Realtek", "TI", "Cirrus Logic", "Qualcomm", "ESS", "Maxim", "Infineon", "Novatek"];
export const PAYMENT_TERMS = ["Net 30", "Net 45", "Net 60", "OA 90", "T/T 預付"];

export const VISIT_KIND_LABEL: Record<string, string> = { VISIT: "拜訪", PHONE: "電話", VIDEO: "視訊", EMAIL: "Email", EXPO: "展會" };

export const QUOTE_STATUS_LABEL: Record<string, string> = {
  PENDING_APPROVAL: "待處長核准", REJECTED: "特價駁回", PENDING: "待回覆", CONFIRMED: "已確認", CANCELLED: "取消",
};
export const ORDER_STATUS_LABEL: Record<string, string> = { CONFIRMED: "已確認", SHIPPED: "已出貨", CANCELLED: "取消" };
export const DOC_TYPE_LABEL: Record<string, string> = { QUOTE: "報價", ORDER: "訂單" };
export const QUOTE_STATUS_TONE: Record<string, "gray" | "green" | "red" | "amber" | "blue" | "purple"> = {
  PENDING_APPROVAL: "purple", REJECTED: "red", PENDING: "blue", CONFIRMED: "green", CANCELLED: "gray", SHIPPED: "green",
};
export function docStatusLabel(type: string, status: string) {
  return (type === "ORDER" ? ORDER_STATUS_LABEL : QUOTE_STATUS_LABEL)[status] ?? status;
}

export const QUOTE_COMPANY_NAME = "（範例）音訊科技股份有限公司";
export const QUOTE_TERMS = [
  "本報價單所列價格以美金（USD）計價，未含運費、保險與關稅，除非另有註明。",
  "報價有效期限為開立日起 30 日，逾期須重新確認價格與交期。",
  "付款條件依雙方合約或另行約定；出貨前如信用額度不足，保留調整付款方式之權利。",
  "交期以接受訂單後之產能排程確認為準，最小訂購量與包裝單位依原廠規定。",
  "本報價單內容屬機密資訊，未經書面同意不得轉知第三方。",
];

/** TWD → USD 預算匯率（EIS 報表匯入用） */
export const BUDGET_FX_TWD = 28.51;
/** 年度目標對照年度（2027 BP） */
export const BP_YEAR = 2027;
export const DEFAULT_TARGET_AMOUNT = 1_000_000;

export const AUDIT_ACTIONS = ["VIEW", "CREATE", "UPDATE", "DELETE", "EXPORT", "BULK", "LOGIN", "LOGOUT", "LOGIN_FAILED", "ACCOUNT_LOCKED", "MFA_ENABLE", "MFA_RESET", "PASSWORD_CHANGE", "UPLOAD", "DOWNLOAD", "ACCESS_DENIED", "IMPORT", "STAGE_CHANGE", "APPROVE", "REJECT", "TRANSFER"];

/** 產品顯示名稱（側邊欄、登入頁） */
export const APP_NAME = "業務 CRM 示範站";
export const APP_TAGLINE = "業務處商機與代理商管理";

/** 階段代碼的中文說明（顯示仍以代碼為主，說明只做圖例與輔助） */
export const STAGE_LEGEND: { code: string; short: string }[] = [
  { code: "NBO", short: "新案" },
  { code: "Pending", short: "評估中" },
  { code: "EVB", short: "送樣" },
  { code: "DI", short: "設計導入" },
  { code: "DW", short: "設計勝出" },
  { code: "PR", short: "試產" },
  { code: "MP", short: "量產" },
  { code: "Fail", short: "結案失敗" },
];
export function stageShort(code: string): string | undefined {
  return STAGE_LEGEND.find((s) => s.code === code)?.short;
}
export function stageCaption(code: string): string {
  const s = stageShort(code);
  return s ? `${code} ${s}` : code;
}
