import type { TourStep } from "./Tour";

/** 內部角色在導覽上的分類（業務／經理處長／管理者） */
export type InternalTourRole = "rep" | "manager" | "admin";

const nav = (href: string) => [`[data-tour="nav-${href}"]`, '[data-tour="menu"]'];
const helper = ['[data-tour="xiaohua"]'];

const welcome = (who: string): TourStep => ({
  title: `嗨，${who}！我是小驊`,
  body: "第一次來嗎？我用 1 分鐘帶你認識左邊的選單。隨時可以按「跳過」，之後點右下角的我就能再看一次。",
});

const finale: TourStep = {
  targets: helper,
  title: "有問題就點我",
  body: "右下角的小驊會給你這一頁的小提醒，也能「重看導覽」或「打開操作手冊」。祝你上手順利！",
};

export function internalTourSteps(role: InternalTourRole): TourStep[] {
  const dashboard: TourStep = { targets: nav("/dashboard"), title: "總覽", body: "登入後的首頁：年度目標達成率、已下單金額、加權預估營收（US$）和逾期待辦，一眼看完。" };
  const opp: TourStep = { targets: nav("/opportunities"), title: "商機看板", body: "依 NBO → Pending → EVB → DI → DW → PR → MP 排列，拖曳卡片就能換階段；轉 Fail 要填失敗原因。" };
  if (role === "rep") {
    return [
      welcome("業務夥伴"),
      dashboard,
      opp,
      { targets: nav("/quotes"), title: "報價與訂單", body: "按「新增報價」一次填多個料號；單價一律 US$ 兩位小數，低於底價會變成「待處長核准」。" },
      { targets: nav("/visits"), title: "客戶拜訪", body: "記錄拜訪內容、決議和待辦；逾期沒完成會標紅，右上角鈴鐺也會提醒。" },
      finale,
    ];
  }
  return [
    welcome(role === "admin" ? "管理者" : "主管"),
    dashboard,
    opp,
    { targets: nav("/registrations"), title: "代理商審核", body: "代理商送來的客戶報備、訂單和期初異動都在「代理商審核」這一區，核准或駁回都會留下紀錄。" },
    role === "admin"
      ? { targets: nav("/admin/users"), title: "使用者管理", body: "用 Excel 批次建立同仁與代理商帳號，系統會產生一次性密碼；也能重設 MFA、解除鎖定、啟用或停用。" }
      : { targets: nav("/reports"), title: "業績報表", body: "業績報表、預估營收、業務週報都在「報表與匯入」，可依區域（台灣／中國大陸）切換。" },
    finale,
  ];
}

export function partnerTourSteps(code: string): TourStep[] {
  const p = (sub: string) => [`[data-tour="pnav-${sub || "home"}"]`, '[data-tour="menu"]'];
  void code;
  return [
    welcome("代理商夥伴"),
    { targets: p("/registrations"), title: "1. 先報備客戶", body: "新的終端客戶要先在「客戶報備」送出，原廠業務核准後，下單和 POS 才能選到這個客戶。" },
    { targets: p("/opening"), title: "2. 填期初庫存", body: "填一次系統啟用時手上的庫存，送出後就鎖定；之後要改請按「提出修改申請」。" },
    { targets: p("/orders"), title: "3. 下單", body: "每一行先選終端客戶，再選料號、填數量，單價會自動帶出（US$ 兩位小數，無法手改）。下單人員送出後由貴公司主管核准，再送原廠；核准或退回都會出現在「通知」。" },
    { targets: p("/pos"), title: "4. 每月回填 POS 銷售明細", body: "POS 是貴司賣給終端客戶的銷售明細（客戶、料號、數量、日期），不是庫存；可單筆輸入，也能下載 Excel 範本後上傳。" },
    finale,
  ];
}

/** 各頁一句話小提醒（依路徑前綴比對，取最長者） */
const INTERNAL_TIPS: [string, string][] = [
  ["/dashboard", "上方四張快速卡片可直接「新增商機」「開立報價」；切換右上角區域篩選看台灣或中國大陸。"],
  ["/opportunities", "拖曳卡片換階段；要一次建很多筆，用「Excel 批次貼上新增商機」從 Excel 複製貼上。"],
  ["/quotes", "按「新增報價」可一次填多個料號；單價自動四捨五入到兩位小數（US$）。"],
  ["/quotes/new", "從 Excel 複製料號／數量／單價，用「從 Excel 貼上料號／數量／單價」一次帶入。"],
  ["/visits", "拜訪完記得填「決議」和「到期日」，到期沒完成會標紅提醒。"],
  ["/customers", "先用搜尋找找看有沒有同名客戶，避免重複建立；標「疑似重複」的請留意。"],
  ["/distributors", "點進代理商可看聯絡人、代理商入口帳號與出貨累計。"],
  ["/products", "這裡查料號與 ASP；價格以 US$ 兩位小數顯示。"],
  ["/pricing", "價格書與特價（SPO）在這裡維護，報價低於底價時會送處長核准。"],
  ["/registrations", "核准報備會自動建立正式客戶；駁回請寫清楚理由，代理商看得到。"],
  ["/distributor-orders", "確認訂單後會出現「標記已出貨」；駁回理由會同步給代理商，請勿寫入底價。"],
  ["/forecast", "預估營收＝數量 × 單價 × 階段機率，Fail 不計入。"],
  ["/reports", "報表可依區域切換；匯出會留下稽核紀錄。"],
  ["/weekly-report", "選週次看本週拜訪、階段異動和逾期待辦，可「存成快照」。"],
  ["/documents", "月報、庫存表等檔案上傳到這裡集中保存。"],
  ["/import", "先選資料類型、下載範本，預覽沒問題再確認匯入；主檔匯入由管理者操作。"],
  ["/admin/users", "批次建帳後會顯示一次性密碼，請私下交給本人；首次登入要改密碼並綁 MFA。"],
  ["/search", "可搜尋料號、代理商、客戶、商機。"],
];

const PARTNER_TIPS: [string, string][] = [
  ["", "建議順序：客戶報備 → 期初庫存 → 下單 → 每月 POS 銷售明細回填。"],
  ["/registrations", "核准前可等待業務確認；核准後資料不可修改，請確認英文名稱正確。"],
  ["/opening", "期初只能填一次，送出即鎖定；沒有庫存的型號留空或填 0。"],
  ["/orders", "訂單狀態：待貴公司主管核准 → 待原廠確認 → 已確認 → 已出貨；退回會顯示理由。"],
  ["/orders/new", "每一行第一欄選終端客戶；單價由系統帶出無法修改；可用「從 Excel 貼上多列 / 上傳清單」一次帶入多行。"],
  ["/pos", "POS＝賣給終端客戶的銷售明細（不是庫存）；上傳前先「下載 Excel 範本（.xlsx）」，客戶需是已核准的客戶。"],
  ["/notifications", "送出、核准、退回都會通知；按「全部標為已讀」清除提醒。"],
  ["/inventory", "推算庫存＝期初＋原廠出貨－已回報銷貨，截至前一個月底。"],
  ["/documents", "文件／報告專區目前暫未開放。"],
  ["/security", "可在這裡改密碼；手機換新時請先聯絡原廠業務重設 MFA。"],
];

function pick(list: [string, string][], path: string): string | null {
  let best: [string, string] | null = null;
  for (const item of list) {
    const [pre] = item;
    const hit = pre === "" ? path === "" : path === pre || path.startsWith(pre + "/");
    if (hit && (!best || pre.length > best[0].length)) best = item;
  }
  return best ? best[1] : null;
}

export function internalTip(pathname: string): string | null {
  return pick(INTERNAL_TIPS, pathname);
}

export function partnerTip(pathname: string, code: string): string | null {
  const base = `/partner/${code}`;
  if (!pathname.startsWith(base)) return null;
  return pick(PARTNER_TIPS, pathname.slice(base.length).replace(/\/+$/, ""));
}
