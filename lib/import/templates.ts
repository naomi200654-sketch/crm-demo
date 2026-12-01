import ExcelJS from "exceljs";
import { IMPORT_TYPES, isImportType, templateCsv, type ImportType } from "@/lib/import/run";
import { IMPORT_TYPE_COLUMNS, INTERNAL_USER_COLUMNS, PARTNER_USER_COLUMNS, SHIPMENT_COLUMNS } from "@/lib/import/type-columns";

export async function writeXlsxBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function buildTwoSheetTemplate(opts: {
  dataName?: string;
  headers: string[];
  samples: (string | number)[][];
  notes: [string, string][];
  extraSheets?: { name: string; headers: string[]; rows: (string | number)[][] }[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "業務 CRM 示範站";
  const data = wb.addWorksheet(opts.dataName ?? "資料填寫");
  data.addRow(opts.headers).font = { bold: true };
  data.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
  for (const r of opts.samples) data.addRow(r);
  opts.headers.forEach((_, i) => { data.getColumn(i + 1).width = Math.min(28, Math.max(14, String(opts.headers[i]).length + 4)); });
  data.views = [{ state: "frozen", ySplit: 1 }];
  const help = wb.addWorksheet("欄位說明");
  help.addRow(["欄位", "說明"]).font = { bold: true };
  help.addRow(["（注意）", "「資料填寫」工作表中的範例列僅供對照，匯入前請刪除或改成真實資料。"]);
  for (const [k, v] of opts.notes) help.addRow([k, v]);
  help.getColumn(1).width = 28;
  help.getColumn(2).width = 80;
  for (const sh of opts.extraSheets ?? []) {
    const ws = wb.addWorksheet(sh.name);
    ws.addRow(sh.headers).font = { bold: true };
    sh.rows.forEach((r) => ws.addRow(r));
    sh.headers.forEach((_, i) => { ws.getColumn(i + 1).width = 24; });
  }
  return writeXlsxBuffer(wb);
}

const SAMPLE_NOTE = "（範例，請刪除）";

function csvHeaders(type: ImportType): string[] {
  const line = templateCsv(type).replace(/^\uFEFF/, "").split(/\n/)[0] ?? "";
  return line.split(",").map((h) => h.replace(/^"|"$/g, "").replace(/""/g, '"').trim()).filter(Boolean);
}

function samplesFor(type: ImportType, headers: string[]): (string | number)[][] {
  const row = (map: Record<string, string | number>): (string | number)[] => headers.map((h) => map[h] ?? "");
  if (type === "customers") {
    return [
      row({ "代理商代碼": "D-HS-TW", "客戶名稱（英文/主要）": `Example Audio Ltd ${SAMPLE_NOTE}`, "中文名稱": "範例音響股份有限公司", "區域": "TW", "聯絡窗口": "王小明", "聯絡人 Email": "demo@example.com", "應用": "耳機", "備註": SAMPLE_NOTE }),
      row({ "代理商代碼": "D-HS-TW", "客戶名稱（英文/主要）": `Demo Consumer Inc ${SAMPLE_NOTE}`, "中文名稱": "範例消費電子", "區域": "CN", "聯絡窗口": "李示範", "應用": "音箱", "備註": SAMPLE_NOTE }),
    ];
  }
  if (type === "distributors") {
    return [
      row({ "代理商名稱": `Demo Disty ${SAMPLE_NOTE}`, "代碼": "DEMO_X", "區域": "TW", "負責業務": "示範業務", "來源/備註": SAMPLE_NOTE }),
      row({ "代理商名稱": `Sample Partner ${SAMPLE_NOTE}`, "代碼": "DEMO_Y", "區域": "CN", "來源/備註": SAMPLE_NOTE }),
    ];
  }
  if (type === "contacts") {
    return [
      row({ "姓名": "王小明", "英文姓名": "Ming Wang", "職稱": "採購", "公司": `Example Audio Ltd ${SAMPLE_NOTE}`, "Email": "demo@example.com", "備註": SAMPLE_NOTE }),
      row({ "姓名": "李示範", "公司": `Demo Consumer Inc ${SAMPLE_NOTE}`, "Email": "demo2@example.com", "備註": SAMPLE_NOTE }),
    ];
  }
  if (type === "spo") {
    return [
      row({ "生效日期": "2026-01-01", "到期日": "2026-12-31", "代理商": "D-HS-TW", "終端客戶": `Example Audio Ltd ${SAMPLE_NOTE}`, "P/N": "ZQ1101", "月數量": 1000, "新 Cost": 0.85, "備註": SAMPLE_NOTE }),
      row({ "生效日期": "2026-01-01", "到期日": "2026-06-30", "代理商": "D-HS-TW", "終端客戶": `Demo Consumer Inc ${SAMPLE_NOTE}`, "P/N": "ZQ6100", "月數量": 500, "新 Cost": 0.42, "備註": SAMPLE_NOTE }),
    ];
  }
  if (type === "pricebook") {
    return [
      row({ "P/N": "ZQ1101", "Application（產品線）": "Audio", "Disty Cost": 0.80, "<1Ku": 1.20, "1-10Ku": 1.05, "11-30Ku": 0.95, "Remark": SAMPLE_NOTE }),
      row({ "P/N": "ZQ6100", "Application（產品線）": "USB Audio", "Disty Cost": 0.40, "<1Ku": 0.70, "1-10Ku": 0.60, "Remark": SAMPLE_NOTE }),
    ];
  }
  if (type === "dts" || type === "pos") {
    const cols = IMPORT_TYPE_COLUMNS[type] ?? [];
    return [0, 1].map((i) => headers.map((h, idx) => {
      const key = cols[idx]?.key;
      if (key === "customer" || h.includes("Customer")) return i === 0 ? `Example Audio Ltd ${SAMPLE_NOTE}` : `Demo Consumer Inc ${SAMPLE_NOTE}`;
      if (key === "pn" || h.includes("P/N") || h.includes("Part")) return i === 0 ? "ZQ1101" : "ZQ6100";
      if (key === "qty" || key === "volume") return i === 0 ? 1000 : 500;
      if (key === "date" || h.toLowerCase().includes("date")) return "2026-01-15";
      if (key === "distributor" || h.includes("Disti")) return "D-HS-TW";
      if (key === "asp" || key === "unitPrice" || key === "distyCost") return 0.85;
      return idx === headers.length - 1 ? SAMPLE_NOTE : "";
    }));
  }
  return [headers.map((h, i) => (i === 0 ? `範例列 1 ${SAMPLE_NOTE}` : "")), headers.map((h, i) => (i === 0 ? `範例列 2 ${SAMPLE_NOTE}` : ""))];
}

export async function importTypeTemplateXlsx(type: ImportType): Promise<Buffer> {
  if (!isImportType(type) || type === "alias") throw new Error("類型不正確");
  const headers = csvHeaders(type);
  const cols = IMPORT_TYPE_COLUMNS[type] ?? [];
  const notes: [string, string][] = cols.map((c) => [c.label, c.required ? "必填。" : "選填。可使用中英文別名作為標題。"]);
  notes.unshift(["類型", IMPORT_TYPES[type].label + (IMPORT_TYPES[type].dryRunOnly ? "（目前僅預覽，不會寫入）" : "")]);
  return buildTwoSheetTemplate({ headers, samples: samplesFor(type, headers), notes });
}

export async function shipmentTemplateXlsx(): Promise<Buffer> {
  return buildTwoSheetTemplate({
    headers: SHIPMENT_COLUMNS.map((c) => c.key),
    samples: [
      ["D-HS-TW", "ZQ1101", 1000, "2026-01-15"],
      ["D-HS-TW", "ZQ6100", -50, "2026-01-20"],
    ],
    notes: [
      ["distributorCode", "代理商代碼，須與系統中已存在的代碼完全相同。範例列請刪除。"],
      ["model", "產品型號（料號），須已存在於產品主檔。"],
      ["qty", "整數，不可為 0；退貨請填負數。"],
      ["shipDate", "出貨日，格式 YYYY-MM-DD 或 YYYY/MM/DD。"],
    ],
  });
}

export function shipmentTemplateCsv(): string {
  return "distributorCode,model,qty,shipDate\nD-HS-TW,ZQ1101,1000,2026-01-15\nD-HS-TW,ZQ6100,-50,2026-01-20\n";
}

export async function internalUserTemplateXlsx(): Promise<Buffer> {
  return buildTwoSheetTemplate({
    headers: INTERNAL_USER_COLUMNS.map((c) => c.label),
    samples: [
      ["rep.demo@example.com", "Demo Rep（範例）", "王示範（範例）", "REP", "TW", "CM999", "否", "DEMO_A,DEMO_B"],
      ["mgr.demo@example.com", "Demo Manager（範例）", "李主管（範例）", "主管", "CN", "", "是", ""],
    ],
    notes: [
      ["Email（必填）", "內部登入用 Email，系統自動轉小寫且不可重複。範例列使用 example.com，匯入前請刪除。"],
      ["姓名（必填）", "英文名或主要顯示名稱（最多 60 字）。"],
      ["中文姓名（選填）", "中文姓名，匯入對照負責業務時可一併比對。"],
      ["角色（必填）", "可填 ADMIN / MANAGER / REP，或中文「管理者」「主管」「業務」。"],
      ["區域（必填）", "可填 TW / CN，或中文「台灣」「大陸」「中國大陸」。"],
      ["ERP 業務代號（選填）", "對應 ERP 系統之業務代碼（例：CM999）。"],
      ["處長（選填）", "可填 是 / Y / true（僅對 MANAGER 角色生效，其他角色一律為否）。"],
      ["負責代理商代碼（選填）", "代理商代碼，多個請以 , 、 ; 分隔；會將該代理商負責業務設為此人。代碼不存在將導致整批退回。"],
      ["批次規則", "單次最多 200 列；全有或全無（任一列有誤即整批不寫入）。系統自動產生 16 碼一次性密碼，首次登入強制改密碼並綁定 MFA。"],
    ],
  });
}

export async function partnerUserTemplateXlsx(): Promise<Buffer> {
  return buildTwoSheetTemplate({
    headers: PARTNER_USER_COLUMNS.map((c) => c.label),
    samples: [
      ["DEMO_A", "demo.partner1", "陳代理（範例）", "partner1@example.com"],
      ["DEMO_A", "demo.partner2", "林窗口（範例）", "partner2@example.com"],
    ],
    notes: [
      ["代理商代碼（必填）", "須為系統中已啟用且已設定入口代碼（portalSlug）的代理商代碼。範例列請刪除。"],
      ["帳號（必填）", "代理商入口登入用 username：3–40 碼小寫英數字及 . _ -（開頭須為英數字），全系統唯一。"],
      ["姓名（必填）", "聯絡人／使用者姓名（最多 60 字）。"],
      ["Email（必填）", "聯絡 Email，自動轉小寫，全系統唯一。"],
      ["批次規則", "單次最多 200 列；全有或全無。系統自動產生 16 碼一次性密碼（不含帳號名稱），首次登入強制綁定 MFA 並改密碼。"],
    ],
  });
}
