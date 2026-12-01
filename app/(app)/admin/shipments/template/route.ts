import { requireAdmin } from "@/lib/session";
import { shipmentTemplateCsv, shipmentTemplateXlsx } from "@/lib/import/templates";

export async function GET(req: Request) {
  await requireAdmin();
  const format = new URL(req.url).searchParams.get("format") ?? "xlsx";
  if (format === "csv") {
    return new Response(shipmentTemplateCsv(), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="shipment-template.csv"', "Cache-Control": "no-store" },
    });
  }
  const buf = await shipmentTemplateXlsx();
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="shipment-template.xlsx"', "Cache-Control": "no-store" },
  });
}
