/**
 * 欄位標頭中英文別名對應。標頭經 headerKey() 正規化（小寫、移除空白與標點）後比對。
 * 未對應的欄位由匯入器放入備註；管理頁預覽可手動覆寫對應（override）。
 */
export const headerKey = (h: string) => h.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

export type Catalog = Record<string, { label: string; aliases: string[]; patterns?: RegExp[] }>;

export const CUSTOMER_FIELDS: Catalog = {
  distributor: { label: "代理商", aliases: ["代理商", "代理商名稱", "distributor", "distributorname", "disti", "disty", "經銷商", "通路", "歸屬代理商"] },
  distributorCode: { label: "代理商代碼", aliases: ["代理商代碼", "distributorcode", "distycode", "代碼"] },
  name: { label: "客戶名稱（英文/主要）", aliases: ["名稱", "客戶名稱", "客戶", "customername", "customer", "company", "companyname", "公司", "公司名稱", "customernameenglish", "英文名稱", "englishname", "name"] },
  nameZh: { label: "中文名稱", aliases: ["中文名稱", "客戶中文名稱", "customernamechinese", "namezh", "chinesename", "中文名", "公司中文名稱"] },
  region: { label: "區域", aliases: ["區域", "地區", "region", "area", "customerlocation", "location", "國家", "country", "所在地"] },
  contactName: { label: "聯絡窗口", aliases: ["聯絡窗口", "聯絡人", "窗口", "contact", "contactname", "customercontactwindow", "contactwindow", "聯絡人姓名"] },
  contactEmail: { label: "聯絡人 Email", aliases: ["customercontactwindowemailaddress", "contactemail", "聯絡人email", "聯絡人信箱", "窗口email", "email", "emailaddress", "電子信箱", "信箱"] },
  contactTitle: { label: "職稱", aliases: ["職稱", "title", "jobtitle", "contacttitle"] },
  contactPhone: { label: "電話", aliases: ["電話", "市話", "phone", "tel", "telephone", "contactphone"] },
  contactMobile: { label: "手機", aliases: ["手機", "mobile", "cell", "cellphone"] },
  tier: { label: "等級", aliases: ["等級", "tier", "customerlevel", "level", "客戶等級"] },
  owner: { label: "負責業務", aliases: ["負責業務", "業務", "sales", "owner", "salesowner", "distyowner", "業務員", "負責人"] },
  status: { label: "狀態", aliases: ["狀態", "status", "客戶狀態"] },
  application: { label: "應用", aliases: ["應用", "application", "app", "終端應用"] },
  note: { label: "備註", aliases: ["備註", "remark", "remarks", "note", "notes", "說明", "memo"] },
  website: { label: "網站", aliases: ["網站", "website", "customerwebsite", "url", "web", "網址"] },
  taxId: { label: "統一編號", aliases: ["統一編號", "統編", "taxid", "vat", "vatno"] },
  address: { label: "地址", aliases: ["地址", "address", "addr"] },
};

/** Microsoft Forms 匯出（代理商客戶名單註冊表）專用欄位 */
export const FORMS_FIELDS: Catalog = {
  formId: { label: "表單 Id", aliases: ["id"] },
  startTime: { label: "開始時間", aliases: ["開始時間", "starttime"] },
  endTime: { label: "完成時間", aliases: ["完成時間", "completiontime", "endtime"] },
  formEmail: { label: "表單電子郵件", aliases: ["電子郵件"] },
  formName: { label: "表單名稱", aliases: ["名稱"] },
  filledBy: { label: "Fill By（代理商側填表人）", aliases: ["fillby", "filledby"] },
  filledByEmail: { label: "Fill By Email", aliases: ["emailaddrerss", "emailaddress", "fillbyemail"] },
  question: { label: "問題", aliases: ["問題"] },
};

export const NAMECARD_FIELDS: Catalog = {
  name: { label: "姓名", aliases: ["姓名", "name", "namezh", "中文姓名", "fullname", "fn"] },
  nameEn: { label: "英文姓名", aliases: ["英文姓名", "fnen", "nameen", "englishname"] },
  title: { label: "職稱", aliases: ["職稱", "職位1", "title", "jobtitle"] },
  department: { label: "部門", aliases: ["部門", "部門1", "department", "dept"] },
  company: { label: "公司", aliases: ["公司", "公司1", "organization", "org", "company"] },
  companyEn: { label: "英文公司名", aliases: ["英文公司名", "companyen"] },
  mobile: { label: "手機", aliases: ["手機", "手機1", "mobile", "cell"] },
  phone: { label: "市話", aliases: ["市話", "電話1", "workphone", "tel", "phone", "電話"] },
  ext: { label: "分機", aliases: ["分機", "ext"] },
  fax: { label: "傳真", aliases: ["傳真", "傳真1", "fax"] },
  email: { label: "Email", aliases: ["email", "郵箱1", "電子郵件", "信箱", "mail"] },
  mobile2: { label: "手機2", aliases: ["手機2"] },
  address: { label: "地址", aliases: ["地址", "address", "地址1街道1"] },
  addressEn: { label: "英文地址", aliases: ["英文地址"] },
  website: { label: "網站", aliases: ["網站", "網頁", "website", "url"] },
  taxId: { label: "統一編號", aliases: ["統一編號", "統編", "taxid"] },
  tag: { label: "分類/標籤", aliases: ["分類標籤", "分類", "標籤", "tag", "分組"] },
  note: { label: "備註", aliases: ["備註", "notes", "note", "備註1", "remark"] },
};

export const DISTRIBUTOR_FIELDS: Catalog = {
  name: { label: "代理商名稱", aliases: ["distributorname", "代理商", "代理商名稱", "名稱", "name", "distributor"] },
  code: { label: "代碼", aliases: ["code", "代碼", "代理商代碼", "distributorcode"] },
  region: { label: "區域", aliases: ["region", "區域", "地區"] },
  subRegion: { label: "子區域/損益群組", aliases: ["subregionorpnlgroup", "損益群組", "子區域"] },
  owner: { label: "負責業務", aliases: ["salesowner", "salesownerasstated", "owner", "負責業務", "業務", "distyowner"] },
  note: { label: "來源/備註", aliases: ["sourceandnotes", "備註", "note", "notes", "remark"] },
};

export const SPO_FIELDS: Catalog = {
  validFrom: { label: "生效日期", aliases: ["生效日期", "生效日", "effectivedate", "validfrom", "effective"] },
  validTo: { label: "到期日", aliases: ["到期日", "失效日期", "到期日期", "validto", "expiry", "expirydate", "expiredate"] },
  distributor: { label: "代理商", aliases: ["代理商", "distributor", "disti", "disty", "分頁"] },
  customer: { label: "終端客戶", aliases: ["終端客戶", "客戶", "customer", "endcustomer", "代理商分頁內客戶", "分頁內客戶"] },
  pn: { label: "P/N", aliases: ["pn", "p/n", "partno", "partnumber", "品名", "料號", "vendorpart"] },
  monthlyQty: { label: "月數量", aliases: ["數量月", "月數量", "monthlyqty", "qty", "數量"] },
  origCost: { label: "原 Cost", aliases: ["原cost", "origcost", "oldcost"] },
  origResale: { label: "原 Resale", aliases: ["原resale", "origresale", "oldresale"] },
  newCost: { label: "新 Cost", aliases: ["新cost", "newcost", "cost"] },
  newResale: { label: "新 Resale", aliases: ["新resale", "newresale", "resale"] },
  note: { label: "備註", aliases: ["備註", "note", "remark", "是否適用本報價"] },
  status: { label: "狀態", aliases: ["狀態", "status"] },
};

/** 以別名自動對應；回傳 colIndex → field。同一欄位只取第一個命中的標頭。 */
export function autoMap(headers: string[], catalogs: Catalog[], override?: Record<string, string>): { map: Record<number, string>; unmapped: number[] } {
  const map: Record<number, string> = {};
  const used = new Set<string>();
  const keys = headers.map(headerKey);
  // 手動覆寫優先（key = 欄索引字串；value = 欄位名或 "" 表示忽略）
  if (override) for (const [i, f] of Object.entries(override)) { if (f) { map[+i] = f; used.add(f); } }
  const unmapped: number[] = [];
  keys.forEach((k, i) => {
    if (override && String(i) in override) { if (!override[String(i)]) unmapped.push(i); return; }
    if (!k) return;
    for (const cat of catalogs) {
      for (const [field, def] of Object.entries(cat)) {
        if (used.has(field)) continue;
        if (def.aliases.includes(k) || def.patterns?.some((re) => re.test(k))) { map[i] = field; used.add(field); return; }
      }
    }
    unmapped.push(i);
  });
  return { map, unmapped };
}

/** 是否為 Microsoft Forms 匯出（代理商客戶名單註冊表） */
export function isFormsProfile(headers: string[]): boolean {
  const k = headers.map(headerKey);
  return k.includes("fillby") && (k.includes("customernameenglish") || k.includes("customernamechinese"));
}

export const PB_FIELDS: Catalog = {
  application: { label: "Application（產品線）", aliases: ["application", "應用", "產品線"] },
  pn: { label: "P/N", aliases: ["pn", "partnumber", "料號", "model", "型號"] },
  project: { label: "Project", aliases: ["project"] },
  package: { label: "Package - Pin#", aliases: ["packagepin", "package", "封裝"], patterns: [/^package/] },
  description: { label: "Product Description", aliases: ["productdescription", "description", "說明", "品名"] },
  distyCost: { label: "Disty Cost", aliases: ["distycost", "distycostusd", "disticost", "cost"], patterns: [/^disty?cost/] },
  priceLt1k: { label: "<1Ku", aliases: ["1ku", "pricelt1kuusd", "lt1ku"], patterns: [/(?:^|[^0-9])1ku(?:usd)?$/] },
  price1to10k: { label: "1-10Ku", aliases: ["110ku", "price1to10kuusd"], patterns: [/(?:1to10|110)ku(?:usd)?$/] },
  price11to30k: { label: "11-30Ku", aliases: ["1130ku", "price11to30kuusd"], patterns: [/(?:11to30|1130)ku(?:usd)?$/] },
  priceGt50k: { label: ">50K", aliases: ["50k", "gt50k"] },
  remark: { label: "Remark", aliases: ["notes", "備註"], patterns: [/remark$/] },
  effectiveDate: { label: "生效日（CSV）", aliases: ["effectivedate", "生效日期"] },
  currency: { label: "幣別", aliases: ["currency"] },
  sourceFile: { label: "來源檔", aliases: ["sourcefile"] },
};

/** DTS（Design Tracking）：雙列表頭合併後比對（Nanhang / Lianxin 版面） */
export const DTS_FIELDS: Catalog = {
  distributor: { label: "Disti（代理商）", aliases: ["disti", "disty", "distributor", "代理商"] },
  sales: { label: "Sales（代理商側業務）", aliases: ["sales"] },
  initialDate: { label: "Initial date（立案日）", aliases: ["initialdate", "initial"] },
  level: { label: "Customer Level", aliases: ["customerlevel", "level"] },
  priority: { label: "Project Priority", aliases: ["projectpriority", "priority"] },
  status: { label: "Project Status", aliases: ["projectstatus", "status"] },
  confidence: { label: "Confidence Level", aliases: ["confidencelevel", "confidence"] },
  customer: { label: "Customer", aliases: ["customer"] },
  brand: { label: "Brand Name", aliases: ["brandname", "brand"] },
  modelNo: { label: "OEM/Brand Model#", aliases: ["oembrandnamemodel", "oembrandmodel"] },
  projectName: { label: "Manufacturer Project Name", aliases: ["manufacturerprojectname"] },
  pn: { label: "原廠 Part#", aliases: ["vendorpart", "vendorspn", "pn"] },
  application: { label: "Application", aliases: ["application"] },
  evt: { label: "Design Schedule EVT", aliases: [], patterns: [/designschedule.*evt$/] },
  dvt: { label: "Design Schedule DVT", aliases: [], patterns: [/designschedule.*dvt$/] },
  pvt: { label: "Design Schedule PVT", aliases: [], patterns: [/designschedule.*pvt$/] },
  mp: { label: "Design Schedule MP", aliases: [], patterns: [/designschedule.*mp$/] },
  asp: { label: "ASP (US$)", aliases: [], patterns: [/^asp/] },
  volume: { label: "Potential Volume (K/M)", aliases: [], patterns: [/^potentialvolume/] },
  revenue: { label: "Potential Revenue ($K/M)", aliases: [], patterns: [/^potentialrevenue/] },
  statusUpdate: { label: "Status Update", aliases: ["statusupdate"] },
  actionItems: { label: "Action items", aliases: ["actionitems"] },
  contactName: { label: "客戶窗口姓名", aliases: ["客戶窗口姓名"], patterns: [/contactinformationname$/] },
  contactTitle: { label: "客戶窗口職稱", aliases: ["客戶窗口職稱"], patterns: [/contactinformationtitle$/] },
  contactInfo: { label: "客戶窗口電話/email", aliases: ["客戶窗口電話email"], patterns: [/contactinformationphone/] },
  website: { label: "Customer Website", aliases: [], patterns: [/contactinformationcustomerwebsite$/, /^customerwebsite$/] },
};

/** POS（Lianxin TW 版面） */
export const POS_FIELDS: Catalog = {
  distributor: { label: "Disti", aliases: ["disti", "disty", "distributor", "代理商"] },
  sales: { label: "Sales（代理商業務）", aliases: ["sales"] },
  customer: { label: "Customer（下游客戶）", aliases: ["customer", "客戶"] },
  modelName: { label: "Model Name", aliases: ["modelname"] },
  endCustomer: { label: "End Customer", aliases: ["endcustomer"] },
  application: { label: "Customer's Application", aliases: ["customersapplication", "application"] },
  category: { label: "原廠 Category", aliases: ["vendorscategory", "category"] },
  series: { label: "Series", aliases: ["series"] },
  pn: { label: "原廠 P/N", aliases: ["vendorspn", "pn", "partnumber", "料號"] },
  date: { label: "Shipping Date", aliases: ["shippingdate", "saledate", "出貨日"] },
  distyCost: { label: "Disty Cost (US$)", aliases: ["distycostus", "distycost"] },
  unitPrice: { label: "Unit Price (US$)", aliases: ["unitpriceus", "unitprice"] },
  qty: { label: "Q'ty", aliases: ["qty", "quantity", "數量"] },
  amountUsd: { label: "Amount (US$)", aliases: ["amountus"] },
  amountNtd: { label: "Amount (NT$)", aliases: ["amountnt"] },
  margin: { label: "Gross Margin %", aliases: ["grossmaginpercent", "grossmarginpercent", "grossmagin", "grossmargin"], patterns: [/^grossmag/] },
  note: { label: "Note", aliases: ["note", "備註"] },
};
