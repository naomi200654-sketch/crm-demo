import type { ColumnDef } from "@/lib/import/tabular-paste";
import {
  CUSTOMER_FIELDS, NAMECARD_FIELDS, DISTRIBUTOR_FIELDS, SPO_FIELDS, PB_FIELDS, DTS_FIELDS, POS_FIELDS, type Catalog,
} from "@/lib/import/headers";

function fromCatalog(cat: Catalog, required: string[] = []): ColumnDef[] {
  return Object.entries(cat).map(([key, d]) => ({
    key, label: d.label, aliases: d.aliases, required: required.includes(key),
  }));
}

export const IMPORT_TYPE_COLUMNS: Record<string, ColumnDef[]> = {
  customers: fromCatalog(CUSTOMER_FIELDS, ["name"]),
  contacts: fromCatalog(NAMECARD_FIELDS, ["name"]),
  distributors: fromCatalog(DISTRIBUTOR_FIELDS, ["name", "code"]),
  spo: fromCatalog(SPO_FIELDS, ["pn", "distributor"]),
  pricebook: fromCatalog(PB_FIELDS, ["pn"]),
  dts: fromCatalog(DTS_FIELDS),
  pos: fromCatalog(POS_FIELDS),
};

export const SHIPMENT_COLUMNS: ColumnDef[] = [
  { key: "distributorCode", label: "代理商代碼", aliases: ["distributorcode", "distributor", "代理商", "代理商代碼"], required: true },
  { key: "model", label: "型號", aliases: ["model", "料號", "pn", "產品型號"], required: true },
  { key: "qty", label: "數量", aliases: ["qty", "quantity", "數量"], required: true },
  { key: "shipDate", label: "出貨日", aliases: ["shipdate", "date", "shippingdate", "出貨日期"], required: true },
];

export const POS_UPLOAD_COLUMNS: ColumnDef[] = [
  { key: "distributor", label: "Distributor", aliases: ["distributor", "disti", "代理商"], required: true },
  { key: "customer", label: "客戶名稱", aliases: ["customer", "客戶", "客戶名稱"], required: true },
  { key: "model", label: "產品型號", aliases: ["model", "型號", "產品型號", "pn"], required: true },
  { key: "qty", label: "數量", aliases: ["qty", "quantity", "數量"], required: true },
  { key: "saleDate", label: "銷售日期", aliases: ["saledate", "date", "shippingdate", "銷售日期"], required: true },
];

export const REGISTRATION_COLUMNS: ColumnDef[] = [
  { key: "nameEn", label: "客戶名稱（英文）", aliases: ["nameen", "客戶名稱", "customer", "name"], required: true },
  { key: "nameZh", label: "客戶名稱（中文）", aliases: ["namezh", "中文名稱"] },
  { key: "contactName", label: "聯絡窗口", aliases: ["contactname", "聯絡人", "窗口"], required: true },
  { key: "contactInfo", label: "聯絡方式", aliases: ["contactinfo", "email", "電話"] },
  { key: "application", label: "應用", aliases: ["application", "應用"], required: true },
  { key: "estQty", label: "預估量（顆／年）", aliases: ["estqty", "qty", "數量", "預估量"], required: true },
  { key: "productModel", label: "預計使用料號", aliases: ["productmodel", "model", "料號", "預計料號", "型號"] },
  { key: "targetPrice", label: "預估單價（US$）", aliases: ["targetprice", "price", "unitprice", "單價", "預估單價"] },
  { key: "projectName", label: "專案名稱", aliases: ["projectname", "project", "專案", "專案名稱"] },
];

export const OPENING_COLUMNS: ColumnDef[] = [
  { key: "model", label: "型號", aliases: ["model", "料號", "產品型號", "pn"], required: true },
  { key: "qty", label: "數量", aliases: ["qty", "quantity", "數量"], required: true },
];

export const ORDER_PASTE_COLUMNS: ColumnDef[] = [
  { key: "customer", label: "終端客戶", aliases: ["customer", "endcustomer", "終端客戶", "客戶", "客戶名稱"], required: true },
  { key: "model", label: "料號", aliases: ["model", "料號", "pn", "產品型號"], required: true },
  { key: "qty", label: "數量", aliases: ["qty", "quantity", "數量"], required: true },
];

export const OPP_PASTE_COLUMNS: ColumnDef[] = [
  { key: "customer", label: "客戶", aliases: ["customer", "客戶", "客戶名稱"], required: true },
  { key: "model", label: "料號", aliases: ["model", "料號", "pn", "產品型號"], required: true },
  { key: "qty", label: "數量", aliases: ["qty", "quantity", "數量"], required: true },
  { key: "price", label: "單價", aliases: ["price", "單價", "asp", "unitprice"] },
  { key: "stage", label: "階段", aliases: ["stage", "階段"] },
  { key: "closeMonth", label: "量產月", aliases: ["closemonth", "量產月", "month"] },
];

export const QUOTE_LINE_COLUMNS: ColumnDef[] = [
  { key: "model", label: "料號", aliases: ["model", "料號", "pn", "產品型號"], required: true },
  { key: "qty", label: "數量", aliases: ["qty", "quantity", "數量"], required: true },
  { key: "price", label: "單價", aliases: ["price", "單價", "unitprice", "asp"], required: true },
];

export const INTERNAL_USER_COLUMNS: ColumnDef[] = [
  { key: "email", label: "Email", aliases: ["email", "信箱", "電子郵件", "帳號"], required: true },
  { key: "name", label: "姓名", aliases: ["name", "英文名", "英文姓名", "姓名英文名"], required: true },
  { key: "nameZh", label: "中文姓名", aliases: ["namezh", "中文名", "中文姓名"] },
  { key: "role", label: "角色", aliases: ["role", "角色", "權限"], required: true },
  { key: "region", label: "區域", aliases: ["region", "區域", "地區"], required: true },
  { key: "erpCode", label: "ERP 業務代號", aliases: ["erpcode", "erp", "erp代號", "業務代號"] },
  { key: "isDivisionHead", label: "處長", aliases: ["isdivisionhead", "處長", "是否處長"] },
  { key: "distributorCodes", label: "負責代理商代碼", aliases: ["distributorcodes", "distributors", "代理商代碼", "負責代理商", "負責代理商代碼"] },
];

export const PARTNER_USER_COLUMNS: ColumnDef[] = [
  { key: "distributorCode", label: "代理商代碼", aliases: ["distributorcode", "code", "代理商", "代理商代碼"], required: true },
  { key: "username", label: "帳號", aliases: ["username", "帳號", "登入帳號"], required: true },
  { key: "name", label: "姓名", aliases: ["name", "姓名"], required: true },
  { key: "email", label: "Email", aliases: ["email", "信箱", "電子郵件"], required: true },
];
