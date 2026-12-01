import { notFound } from "next/navigation";
import { requirePartner } from "@/lib/partner/tenant";
import { getPartnerDocument, streamDocument } from "@/lib/documents/service";
import { logAudit } from "@/lib/audit";

export async function GET(_req: Request, { params }: { params: Promise<{ code: string; id: string }> }) {
  const { code, id } = await params;
  const p = await requirePartner(code);
  // 一律以 { id, distributorId, visibility: PARTNER_VISIBLE } 查詢；他家或內部文件 → 404
  const doc = id.length <= 40 ? await getPartnerDocument(p, id) : null;
  if (!doc) notFound();
  await logAudit(p.userId, "DOWNLOAD", "DistributorDocument", doc.id, { name: doc.originalName.slice(0, 120) }, p.distributorId);
  return streamDocument(doc);
}
