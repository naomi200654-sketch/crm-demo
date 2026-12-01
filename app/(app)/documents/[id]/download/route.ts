import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { getInternalDocument, streamDocument } from "@/lib/documents/service";
import { logAudit } from "@/lib/audit";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  // ADMIN/MANAGER 全部；REP 只有自己負責代理商的文件（無權者一律 404）
  const doc = id.length <= 40 ? await getInternalDocument(s, id) : null;
  if (!doc) notFound();
  await logAudit(s.userId, "DOWNLOAD", "DistributorDocument", doc.id, { name: doc.originalName.slice(0, 120), visibility: doc.visibility }, doc.distributorId);
  return streamDocument(doc);
}
