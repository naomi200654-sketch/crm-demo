import { notFound, redirect } from "next/navigation";
import { getPartnerSessionIfAny } from "@/lib/partner/tenant";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** /partner 本身沒有內容：已登入的代理商導向自己的入口，其他一律 404（不洩漏任何入口代碼） */
export default async function PartnerIndex() {
  const s = await getPartnerSessionIfAny();
  if (s?.distributorId) {
    const d = await prisma.distributor.findUnique({ where: { id: s.distributorId }, select: { portalSlug: true } });
    if (d?.portalSlug) redirect(`/partner/${d.portalSlug}`);
  }
  notFound();
}
