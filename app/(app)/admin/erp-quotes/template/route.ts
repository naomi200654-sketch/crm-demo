import { NextResponse } from "next/server";
import { getSession, sessionBlocked } from "@/lib/session";
import { seesAll } from "@/lib/scope";
import { buildTwoSheetTemplate } from "@/lib/import/templates";
import { ERP_QUOTE_COLUMNS } from "@/lib/erp-quotes/core";

/** ERP 報價單匯入範本（假資料，請刪除範例列） */
export async function GET() {
  const s = await getSession();
  if (!s || sessionBlocked(s) || !seesAll(s)) return NextResponse.json({ error: "無權限" }, { status: 403 });
  const buf = await buildTwoSheetTemplate({
    headers: ERP_QUOTE_COLUMNS.map((c) => c.label),
    samples: [
      ["2101-20261201001", "SPO", "DIST_A", "範例客戶甲（範例，請刪除）", "ZQ1001", 0.45, "USD", "2026-12-01", "2029-11-30"],
      ["2110-20261201002", "PB", "", "", "ZQ1001", 0.52, "USD", "2026-12-01", ""],
    ],
    notes: ERP_QUOTE_COLUMNS.map((c) => [c.label, c.required ? "必填" : "選填"] as [string, string]),
  });
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="erp-quote-template.xlsx"', "Cache-Control": "no-store" } });
}
