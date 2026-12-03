import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { getSession, sessionBlocked } from "@/lib/session";
import { isInternal } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { ordersForErpExport } from "@/lib/internal/orders";
import { erpExportRows, ERP_STATUS_LABEL as ST } from "@/lib/internal/erp-export";

export const dynamic = "force-dynamic";

/** 代理商訂單 → ERP 匯入用 Excel（一行明細一列，含子單號、終端客戶、報價單號）。預設只匯出「已確認」 */
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "未登入" }, { status: 401 });
  if (sessionBlocked(s)) return NextResponse.json({ error: "請先完成密碼變更或兩步驟驗證設定" }, { status: 403 });
  if (!isInternal(s)) return NextResponse.json({ error: "無權限" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const st0 = (sp.get("status") ?? "CONFIRMED").split(",").filter((x) => x in ST);
  const status = st0.length ? st0 : ["CONFIRMED"]; // 空或無效 → 只匯出已確認
  const ids = (sp.get("ids") ?? "").split(",").map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 500);
  // 2026-12-03：後台查詢頁「依目前條件匯出」→ 帶 search=1 與查詢條件（不限狀態，除非有指定）
  const search = sp.get("search") === "1" ? { q: sp.get("q") ?? "", cust: sp.get("cust") ?? "", dist: sp.get("dist") ?? "", status: sp.get("st") ?? "", from: sp.get("from") ?? "", to: sp.get("to") ?? "" } : undefined;
  const rows = await ordersForErpExport(s, search ? { search } : { status: ids.length ? undefined : status, ids });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ERP匯入");
  ws.columns = [
    { header: "訂單號", key: "number", width: 22 }, { header: "代理商訂單號（PO）", key: "po", width: 20 }, { header: "子單號", key: "sub", width: 26 }, { header: "序號", key: "lineNo", width: 6 },
    { header: "下單日（台北）", key: "date", width: 14 }, { header: "代理商代號", key: "dcode", width: 12 }, { header: "ERP 客戶代號", key: "erp", width: 14 },
    { header: "代理商", key: "dname", width: 24 }, { header: "客戶代碼", key: "ccode", width: 10 }, { header: "終端客戶（ERP 單身備註）", key: "cust", width: 30 }, { header: "料號", key: "model", width: 16 },
    { header: "數量", key: "qty", width: 10 }, { header: "單價（USD）", key: "price", width: 12 }, { header: "金額（USD）", key: "amount", width: 14 },
    { header: "幣別", key: "cur", width: 6 }, { header: "價格來源", key: "src", width: 10 }, { header: "報價單號", key: "quote", width: 22 }, { header: "報價比對", key: "match", width: 10 },
    { header: "希望交期", key: "rqd", width: 12 }, { header: "狀態", key: "status", width: 14 }, { header: "原廠確認日", key: "rdate", width: 14 },
  ];
  const out = erpExportRows(rows);
  for (const r of out) ws.addRow(r);
  const n = out.length;
  ws.getColumn("price").numFmt = "0.00"; ws.getColumn("amount").numFmt = "#,##0.00";
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
  await logAudit(s.userId, "EXPORT", "DistributorOrder", "erp-export", { orders: rows.length, lines: n, status: search ? "search" : status, ids: ids.length });
  const buf = await wb.xlsx.writeBuffer();
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date()).replace(/-/g, "");
  return new NextResponse(new Uint8Array(buf as ArrayBuffer), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="distributor-orders-erp-${stamp}.xlsx"`, "Cache-Control": "no-store",
  } });
}
