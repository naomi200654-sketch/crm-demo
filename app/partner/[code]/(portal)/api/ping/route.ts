import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/tenant";
import { isSameOrigin } from "@/lib/security/origin";

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { code } = await params;
  try {
    await requirePartner(code, { allowMustChange: true }); // 會更新伺服器端最後活動時間；未登入會 redirect → 轉成 401
  } catch {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
