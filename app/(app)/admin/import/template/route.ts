import { requireAdmin } from "@/lib/session";
import { isImportType, templateCsv } from "@/lib/import/run";
import { importTypeTemplateXlsx } from "@/lib/import/templates";

/** 匯入範本。預設 xlsx（含範例列與欄位說明）；format=csv 保留相容。僅 ADMIN。 */
export async function GET(req: Request) {
  await requireAdmin();
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "";
  const format = (url.searchParams.get("format") ?? "xlsx").toLowerCase();
  if (!isImportType(type) || type === "alias") return new Response("類型不正確", { status: 400 });
  if (format === "csv") {
    return new Response(templateCsv(type), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="import-template-${type}.csv"`, "Cache-Control": "no-store" } });
  }
  const buf = await importTypeTemplateXlsx(type);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="import-template-${type}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
