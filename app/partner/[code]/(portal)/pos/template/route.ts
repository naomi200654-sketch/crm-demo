import { NextResponse } from "next/server";
import { requirePartner } from "@/lib/partner/tenant";
import { buildPosTemplate } from "@/lib/partner/pos";
import { logAudit } from "@/lib/audit";

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const buf = await buildPosTemplate(p);
  await logAudit(p.userId, "EXPORT", "PosTemplate", p.distributorId, { rows: 0 }, p.distributorId);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="POS-template.xlsx"',
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}
