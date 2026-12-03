import { requirePartner } from "@/lib/partner/tenant";
import { buildTwoSheetTemplate } from "@/lib/import/templates";
import { REGISTRATION_COLUMNS } from "@/lib/import/type-columns";

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  await requirePartner(code);
  const buf = await buildTwoSheetTemplate({
    headers: REGISTRATION_COLUMNS.map((c) => c.label),
    samples: [
      ["Example Audio Ltd（範例，請刪除）", "範例音響", "王小明", "demo@example.com", "耳機", 10000, "ZQ1001", 0.45, "範例耳機專案"],
      ["Demo Consumer Inc（範例，請刪除）", "範例消費電子", "李示範", "", "音箱", 5000, "", "", ""],
    ],
    notes: REGISTRATION_COLUMNS.map((c) => [c.label, c.required ? "必填" : "選填"] as [string, string]),
  });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="registration-template.xlsx"', "Cache-Control": "no-store" },
  });
}
