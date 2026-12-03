import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { findDuplicateCustomers, normalizeName, similarity } from "@/lib/customer-match";
import { logAudit } from "@/lib/audit";
import type { PartnerCtx } from "@/lib/partner/tenant";
import { distributorReviewers, notifyUsers } from "@/lib/notify";
import { roundUnitPrice } from "@/lib/format";

/** 代理商可見的報備欄位（明確 select：沒有 dupInfo / dupFlag / 審核人 / customerId / 任何內部欄位） */
export const PARTNER_REG_SELECT = {
  id: true, nameEn: true, nameZh: true, contactName: true, contactInfo: true, application: true, estQty: true, productModel: true, targetPrice: true, projectName: true,
  status: true, rejectReason: true, createdAt: true, reviewedAt: true, lastConfirmedAt: true,
} as const;

const t = (label: string, max: number) => z.string({ error: `請輸入${label}` }).trim().min(1, `請輸入${label}`).max(max, `${label}最多 ${max} 字`);
/** zod 預設會丟棄未知欄位 → client 傳入的 distributorId 等一律被忽略 */
export const registrationSchema = z.object({
  nameEn: t("客戶名稱（英文）", 120),
  nameZh: z.string().trim().max(120, "客戶名稱（中文）最多 120 字").optional().transform((v) => v || null),
  contactName: t("聯絡窗口", 80),
  contactInfo: z.string().trim().max(160, "聯絡方式最多 160 字").optional().transform((v) => v || null),
  application: t("應用", 120),
  estQty: z.coerce.number({ error: "預估量必須是數字" }).int("預估量必須是整數").min(1, "預估量需大於 0").max(2_000_000_000, "預估量過大"),
  // 2026-12-02 會議新增（皆選填）：預計使用料號、預估單價（US$，2 位小數）、專案名稱
  productModel: z.string().trim().max(60, "預計使用料號最多 60 字").optional().transform((v) => (v ? v.toUpperCase() : null)),
  targetPrice: z.union([z.string(), z.number()]).optional()
    .transform((v) => (v == null ? "" : String(v).trim().replace(/^US\$/i, "").replace(/,/g, "")))
    .refine((v) => v === "" || (/^\d+(\.\d+)?$/.test(v) && roundUnitPrice(Number(v)) > 0 && Number(v) < 1_000_000), "預估單價需為大於 0 的數字（US$）")
    .transform((v) => (v === "" ? null : roundUnitPrice(Number(v)))),
  projectName: z.string().trim().max(120, "專案名稱最多 120 字").optional().transform((v) => v || null),
});

export function listRegistrations(ctx: PartnerCtx) {
  return prisma.customerRegistration.findMany({ where: { distributorId: ctx.distributorId }, orderBy: { createdAt: "desc" }, take: 200, select: PARTNER_REG_SELECT });
}
/** 以 { id, distributorId } 查詢：他家代理商的報備一律查不到（404） */
export function getRegistration(ctx: PartnerCtx, id: string) {
  return prisma.customerRegistration.findFirst({ where: { id, distributorId: ctx.distributorId }, select: PARTNER_REG_SELECT });
}

export type DupInfo = { customers: { id: string; name: string; distributorName: string | null; exact: boolean }[]; registrations: { id: string; distributorId: string; nameEn: string; status: string; exact: boolean }[] };

/** 模糊比對：既有客戶 + 所有代理商（含自己）的待審/已核准報備。結果只存內部欄位，不回傳代理商 */
export async function checkRegistrationDup(names: (string | null)[], excludeId?: string): Promise<DupInfo> {
  const customers = await findDuplicateCustomers(names, undefined);
  const keys = names.filter((n): n is string => !!n).map(normalizeName).filter((k) => k.length >= 2);
  const regs = await prisma.customerRegistration.findMany({ where: { status: { in: ["PENDING", "APPROVED"] } }, select: { id: true, distributorId: true, nameEn: true, nameZh: true, status: true } });
  const rm: DupInfo["registrations"] = [];
  for (const r of regs) {
    if (r.id === excludeId) continue;
    const cand = [r.nameEn, r.nameZh].filter((x): x is string => !!x).map(normalizeName).filter(Boolean);
    let best = 0;
    for (const k of keys) for (const x of cand) {
      if (k === x) best = 1;
      else if (Math.min(k.length, x.length) >= 4 && (k.includes(x) || x.includes(k))) best = Math.max(best, 0.9);
      else best = Math.max(best, similarity(k, x));
    }
    if (best >= 0.8) rm.push({ id: r.id, distributorId: r.distributorId, nameEn: r.nameEn, status: r.status, exact: best === 1 });
  }
  return { customers: customers.map((c) => ({ id: c.id, name: c.name, distributorName: c.distributorName, exact: c.exact })), registrations: rm.slice(0, 8) };
}

/** 建立報備（狀態一律「待審」）。回傳 dup 只是布林：不揭露任何其他代理商/客戶資訊 */
/** 通知負責業務有新報備（批次時只發一則彙總） */
export async function notifyRegistrationSubmitted(distributorId: string, count: number, firstName: string) {
  try { await notifyRegInner(distributorId, count, firstName); } catch (e) { console.error("[notify] registration", e); }
}
async function notifyRegInner(distributorId: string, count: number, firstName: string) {
  const d = await prisma.distributor.findUnique({ where: { id: distributorId }, select: { name: true } });
  await notifyUsers(await distributorReviewers(distributorId), { kind: "REG_SUBMITTED", title: count > 1 ? `${d?.name ?? "代理商"} 送出 ${count} 筆客戶報備` : `${d?.name ?? "代理商"} 送出客戶報備：${firstName}`, body: "請到「客戶報備審核」確認客戶歸屬與重複。", link: "/registrations" });
}

export async function createRegistration(ctx: PartnerCtx, raw: unknown, opts?: { silent?: boolean }): Promise<{ id: string; dup: boolean }> {
  const v = registrationSchema.safeParse(raw);
  if (!v.success) throw new Error(v.error.issues[0]?.message ?? "輸入資料不正確");
  const info = await checkRegistrationDup([v.data.nameEn, v.data.nameZh]);
  const dup = info.customers.length > 0 || info.registrations.length > 0;
  const row = await prisma.customerRegistration.create({
    data: { ...v.data, distributorId: ctx.distributorId, submittedById: ctx.userId, status: "PENDING", dupFlag: dup, dupInfo: dup ? JSON.stringify(info) : null },
    select: { id: true },
  });
  await logAudit(ctx.userId, "CREATE", "CustomerRegistration", row.id, { dup }, ctx.distributorId);
  if (!opts?.silent) await notifyRegistrationSubmitted(ctx.distributorId, 1, v.data.nameEn);
  return { id: row.id, dup };
}
