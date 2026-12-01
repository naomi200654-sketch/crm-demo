import { requirePartner } from "@/lib/partner/tenant";
import { buildTwoSheetTemplate } from "@/lib/import/templates";
import { OPENING_COLUMNS } from "@/lib/import/type-columns";

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  await requirePartner(code);
  const buf = await buildTwoSheetTemplate({
    headers: OPENING_COLUMNS.map((c) => c.label),
    samples: [
      ["ZQ1101", 500],
      ["ZQ6100", 200],
    ],
    notes: [
      ["型號", "須為系統中已上架的產品型號。範例列請刪除或改成真實庫存。"],
      ["數量", "0 或正整數。未列出的型號視為 0。"],
    ],
  });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="opening-template.xlsx"', "Cache-Control": "no-store" },
  });
}
