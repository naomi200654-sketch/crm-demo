import { requireAdmin } from "@/lib/session";
import { internalUserTemplateXlsx, partnerUserTemplateXlsx } from "@/lib/import/templates";

export async function GET(req: Request) {
  await requireAdmin();
  const type = new URL(req.url).searchParams.get("type") ?? "internal";
  if (type !== "internal" && type !== "partner") {
    return new Response("無效的範本類型（請指定 internal 或 partner）", { status: 400 });
  }
  const buf = type === "partner" ? await partnerUserTemplateXlsx() : await internalUserTemplateXlsx();
  const filename = type === "partner" ? "partner-users-template.xlsx" : "internal-users-template.xlsx";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
