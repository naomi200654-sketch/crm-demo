import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { normalizeName } from "@/lib/customer-match";
import { checkRegistrationDup, type DupInfo } from "@/lib/partner/registrations";
import { PermissionError, type SessionUser } from "@/lib/scope";
import { notifyUsers, partnerBase } from "@/lib/notify";
import { formatAsp } from "@/lib/format";

/** 審核範圍：ADMIN/MANAGER 全部；REP 只有自己負責（Distributor.ownerId）的代理商 */
export function reviewScope(s: SessionUser): Prisma.CustomerRegistrationWhereInput {
  if (s.role === "ADMIN" || s.role === "MANAGER") return {};
  if (s.role === "REP") return { distributor: { ownerId: s.userId } };
  return { id: "__none__" };
}
export function openReqScope(s: SessionUser): Prisma.OpeningChangeRequestWhereInput {
  if (s.role === "ADMIN" || s.role === "MANAGER") return {};
  if (s.role === "REP") return { distributor: { ownerId: s.userId } };
  return { id: "__none__" };
}

export async function listRegistrationsForReview(s: SessionUser) {
  const rows = await prisma.customerRegistration.findMany({
    where: reviewScope(s), orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 200,
    select: {
      id: true, nameEn: true, nameZh: true, contactName: true, contactInfo: true, application: true, estQty: true, productModel: true, targetPrice: true, projectName: true, status: true,
      dupFlag: true, dupInfo: true, rejectReason: true, createdAt: true, reviewedAt: true, lastConfirmedAt: true,
      distributor: { select: { id: true, name: true, code: true, owner: { select: { name: true } } } },
      reviewedBy: { select: { name: true } },
    },
  });
  const regIds = new Set<string>();
  const parsed = rows.map((r) => {
    const info: DupInfo | null = r.dupInfo ? (JSON.parse(r.dupInfo) as DupInfo) : null;
    info?.registrations.forEach((x) => regIds.add(x.distributorId));
    return { ...r, info };
  });
  const dnames = new Map((await prisma.distributor.findMany({ where: { id: { in: [...regIds] } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
  return parsed.map(({ dupInfo: _d, ...r }) => ({ ...r, info: r.info && { customers: r.info.customers, registrations: r.info.registrations.map((x) => ({ ...x, distributorName: dnames.get(x.distributorId) ?? "—" })) } }));
}

export async function approveRegistration(s: SessionUser, id: string, confirmedNoDup: boolean) {
  const reg = await prisma.customerRegistration.findFirst({
    where: { AND: [{ id }, reviewScope(s)] },
    select: { id: true, status: true, nameEn: true, nameZh: true, contactName: true, contactInfo: true, application: true, estQty: true, productModel: true, targetPrice: true, projectName: true, submittedById: true, distributorId: true, distributor: { select: { region: true, ownerId: true, name: true } } },
  });
  if (!reg) throw new PermissionError("找不到此報備或您沒有權限");
  if (reg.status !== "PENDING") throw new Error("此報備已處理過");
  const keys = [reg.nameEn, reg.nameZh].filter((x): x is string => !!x).map(normalizeName).filter((k) => k.length >= 2);

  const created = await prisma.$transaction(async (tx) => {
    // 一個客戶只能屬一家代理商（伺服器端檢查）：已有相同客戶 → 不可核准
    const all = await tx.customer.findMany({ select: { id: true, name: true, nameZh: true, distributor: { select: { name: true } } } });
    for (const c of all) {
      const cand = [c.name, c.nameZh].filter((x): x is string => !!x).map(normalizeName);
      if (keys.some((k) => cand.includes(k))) {
        throw new Error(`已有相同客戶「${c.name}」${c.distributor ? `（屬於 ${c.distributor.name}）` : "（直銷）"}。一個客戶只能屬於一家代理商，請駁回此報備`);
      }
    }
    const dup = await checkRegistrationDup([reg.nameEn, reg.nameZh], reg.id);
    // 其他代理商/自己「已核准」且同名的報備已轉為客戶（上面已擋）；待審的相似報備與相似客戶需人工確認
    if ((dup.customers.length > 0 || dup.registrations.length > 0) && !confirmedNoDup) throw new Error("有疑似重複的客戶或報備，請先確認歸屬與查重並勾選「已確認非重複」");
    const customer = await tx.customer.create({
      data: {
        name: reg.nameEn, nameZh: reg.nameZh, region: reg.distributor.region, distributorId: reg.distributorId,
        contact: [reg.contactName, reg.contactInfo].filter(Boolean).join("，"), tier: "C", status: "REGISTERED",
        ownerId: reg.distributor.ownerId ?? s.userId, note: [`代理商報備：應用 ${reg.application}；預估量 ${reg.estQty}`, reg.projectName && `專案 ${reg.projectName}`, reg.productModel && `預計料號 ${reg.productModel}`, reg.targetPrice != null && `預估單價 ${formatAsp(reg.targetPrice)}`].filter(Boolean).join("；"),
      },
      select: { id: true },
    });
    await tx.customerRegistration.update({ where: { id: reg.id }, data: { status: "APPROVED", reviewedById: s.userId, reviewedAt: new Date(), lastConfirmedAt: new Date(), customerId: customer.id } });
    return customer;
  });
  await logAudit(s.userId, "APPROVE", "CustomerRegistration", reg.id, { customerId: created.id, distributorId: reg.distributorId });
  const base = await partnerBase(reg.distributorId);
  await notifyUsers([reg.submittedById], { kind: "REG_APPROVED", title: `客戶報備已核准：${reg.nameEn}`, body: "此客戶現在可以在下單與 POS 回填中選擇。", link: base ? `${base}/registrations` : null });
  return created.id;
}

export async function rejectRegistration(s: SessionUser, id: string, reason: string) {
  const r = reason.trim();
  if (r.length < 2) throw new Error("請填寫駁回理由");
  if (r.length > 300) throw new Error("駁回理由最多 300 字");
  const reg = await prisma.customerRegistration.findFirst({ where: { AND: [{ id }, reviewScope(s)] }, select: { id: true, status: true, distributorId: true, submittedById: true, nameEn: true } });
  if (!reg) throw new PermissionError("找不到此報備或您沒有權限");
  if (reg.status !== "PENDING") throw new Error("此報備已處理過");
  await prisma.customerRegistration.update({ where: { id }, data: { status: "REJECTED", rejectReason: r, reviewedById: s.userId, reviewedAt: new Date() } });
  await logAudit(s.userId, "REJECT", "CustomerRegistration", id, { reason: r, distributorId: reg.distributorId });
  const base = await partnerBase(reg.distributorId);
  await notifyUsers([reg.submittedById], { kind: "REG_REJECTED", title: `客戶報備被駁回：${reg.nameEn}`, body: `理由：${r}`, link: base ? `${base}/registrations` : null });
}

export function listOpeningRequestsForReview(s: SessionUser) {
  return prisma.openingChangeRequest.findMany({
    where: openReqScope(s), orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 100,
    select: { id: true, newQty: true, reason: true, status: true, createdAt: true, productId: true, distributorId: true, distributor: { select: { name: true } }, product: { select: { model: true } }, requestedBy: { select: { name: true } } },
  });
}

export async function reviewOpeningChange(s: SessionUser, id: string, approve: boolean) {
  const r = await prisma.openingChangeRequest.findFirst({ where: { AND: [{ id }, openReqScope(s)] }, select: { id: true, status: true, distributorId: true, productId: true, newQty: true } });
  if (!r) throw new PermissionError("找不到此申請或您沒有權限");
  if (r.status !== "PENDING") throw new Error("此申請已處理過");
  await prisma.$transaction(async (tx) => {
    if (approve) {
      await tx.inventoryOpening.upsert({
        where: { distributorId_productId: { distributorId: r.distributorId, productId: r.productId } },
        update: { qty: r.newQty, filledAt: new Date() },
        create: { distributorId: r.distributorId, productId: r.productId, qty: r.newQty, filledById: s.userId },
      });
    }
    await tx.openingChangeRequest.update({ where: { id }, data: { status: approve ? "APPROVED" : "REJECTED", reviewedById: s.userId, reviewedAt: new Date() } });
  });
  await logAudit(s.userId, approve ? "APPROVE" : "REJECT", "OpeningChangeRequest", id, { distributorId: r.distributorId, productId: r.productId, newQty: r.newQty });
}

/** 報備重新確認（核准後每 3 個月需更新一次）：更新 lastConfirmedAt */
export async function reconfirmRegistration(s: SessionUser, id: string) {
  const reg = await prisma.customerRegistration.findFirst({ where: { AND: [{ id }, reviewScope(s)] }, select: { id: true, status: true, distributorId: true } });
  if (!reg) throw new PermissionError("找不到此報備或您沒有權限");
  if (reg.status !== "APPROVED") throw new Error("只有已核准的報備可以重新確認");
  await prisma.customerRegistration.update({ where: { id }, data: { lastConfirmedAt: new Date() } });
  await logAudit(s.userId, "UPDATE", "CustomerRegistration", id, { reconfirmed: true }, reg.distributorId);
}
