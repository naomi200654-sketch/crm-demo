import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { isSameOrigin } from "@/lib/security/origin";

/** 前端「繼續使用」/定期回報活動：getSession 會更新伺服器端最後活動時間 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const s = await getSession();
  if (!s) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
