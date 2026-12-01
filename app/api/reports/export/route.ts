import { NextResponse, type NextRequest } from "next/server";
import { getRegionFilter, getSession, sessionBlocked } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { isInternal } from "@/lib/scope";
import { parseParams, runReport, toCsv } from "@/lib/reports";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "未登入" }, { status: 401 });
  if (sessionBlocked(s)) return NextResponse.json({ error: "請先完成密碼變更或兩步驟驗證設定" }, { status: 403 });
  if (!isInternal(s)) return NextResponse.json({ error: "無權限" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const p = parseParams((k) => (sp.get(k) ?? "").trim());
  const result = await runReport(s, await getRegionFilter(s), p);
  await logAudit(s.userId, "EXPORT", "Report", p.type, { rows: result.rows.length, filters: p, role: s.role });
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return new NextResponse(toCsv(result), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="report-${p.type}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
