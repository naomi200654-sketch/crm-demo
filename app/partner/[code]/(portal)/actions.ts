"use server";

import { revalidatePath } from "next/cache";
import { requirePartner } from "@/lib/partner/tenant";
import { partnerDocsEnabled, PHASE1_DISABLED_MSG } from "@/lib/partner/features";
import { createRegistration, notifyRegistrationSubmitted } from "@/lib/partner/registrations";
import { addPosSale, importPosFile, importPosRecords } from "@/lib/partner/pos";
import { parseUploadedTable } from "@/lib/import/parse-upload";
import { requestOpeningChange, submitOpening } from "@/lib/partner/opening";
import { createOrder, distApproveOrder, distRejectOrder, quoteOrder } from "@/lib/partner/orders";
import { markAllRead } from "@/lib/notify";
import { saveDocument } from "@/lib/documents/service";
import { UPLOAD_EXTS } from "@/lib/files/validate";
import { DOC_TYPES } from "@/lib/documents/types";
import { beginEnroll, changePassword, confirmEnroll, regenerateBackupCodes } from "@/lib/authn/login";
import { clearAuthCookies, clientIp, readSessionToken } from "@/lib/authn/cookies";
import { destroySession } from "@/lib/authn/sessions";
import { DEMO_MODE_SECURITY_MSG, demoMode } from "@/lib/security/config";
import { logAudit } from "@/lib/audit";
import { redirect } from "next/navigation";
import type { PartnerResult } from "@/components/partner/forms";

/**
 * 所有 action 的第一個參數 code 只用來比對 URL；distributorId/userId 一律取自 requirePartner() 的 session 結果，
 * FormData 內任何 distributorId / customerId 等欄位都不被信任（需再以 { id, distributorId } 驗證）。
 */
const fail = (e: unknown): PartnerResult => {
  if (e instanceof Error && (e.message === "NEXT_REDIRECT" || e.message === "NEXT_NOT_FOUND" || (e as { digest?: string }).digest?.startsWith("NEXT_"))) throw e;
  return { ok: false, error: e instanceof Error && !/prisma/i.test(e.message) ? e.message : "發生未知錯誤，請稍後再試" };
};
const obj = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));

export async function submitRegistration(code: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    const o = obj(fd) as Record<string, unknown>;
    // 料號下拉沒選、但手動輸入了新料號 → 以手動輸入為準
    if (!String(o.productModel ?? "").trim() && typeof o.productModelOther === "string" && o.productModelOther.trim()) o.productModel = o.productModelOther;
    delete o.productModelOther;
    const r = await createRegistration(ctx, o);
    revalidatePath(`/partner/${code}/registrations`);
    return { ok: true, dup: r.dup, message: r.dup ? "已送出。疑似重複，將由業務確認。目前狀態：待審" : "已送出，目前狀態：待審" };
  } catch (e) { return fail(e); }
}

export async function submitOpeningAction(code: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    const lines = [...fd.entries()].filter(([k, v]) => k.startsWith("qty_") && typeof v === "string" && v.trim() !== "")
      .map(([k, v]) => ({ productId: k.slice(4), qty: v as string }));
    await submitOpening(ctx, lines);
    revalidatePath(`/partner/${code}`, "layout");
    return { ok: true, message: "期初庫存已送出並鎖定" };
  } catch (e) { return fail(e); }
}

export async function requestOpeningChangeAction(code: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    await requestOpeningChange(ctx, obj(fd));
    revalidatePath(`/partner/${code}/opening`);
    return { ok: true, message: "修改申請已送出，待業務確認" };
  } catch (e) { return fail(e); }
}

export async function addPosAction(code: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    await addPosSale(ctx, obj(fd));
    revalidatePath(`/partner/${code}/pos`);
    return { ok: true, message: "已新增 1 筆 POS" };
  } catch (e) { return fail(e); }
}

export async function uploadPosAction(code: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    const f = fd.get("file");
    if (!(f instanceof File)) return { ok: false, error: "請選擇檔案" };
    if (f.size > 5 * 1024 * 1024) return { ok: false, error: "檔案超過 5MB 上限" };
    const r = await importPosFile(ctx, { name: f.name, type: f.type, size: f.size, buffer: Buffer.from(await f.arrayBuffer()) });
    if (!r.ok) return { ok: false, error: `整檔退回：共 ${r.totalErrors} 個問題，請修正後重新上傳`, errors: r.errors, totalErrors: r.totalErrors };
    revalidatePath(`/partner/${code}/pos`);
    return { ok: true, message: `已匯入 ${r.count} 筆 POS` };
  } catch (e) { return fail(e); }
}

export async function uploadDocumentAction(code: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    if (!partnerDocsEnabled()) return { ok: false, error: PHASE1_DISABLED_MSG };
    const f = fd.get("file");
    if (!(f instanceof File)) return { ok: false, error: "請選擇檔案" };
    const type = String(fd.get("type") ?? "");
    if (!(DOC_TYPES as readonly string[]).includes(type)) return { ok: false, error: "請選擇文件類型" };
    const r = await saveDocument({
      distributorId: ctx.distributorId, type, period: String(fd.get("period") ?? "").trim(), file: { name: f.name, buffer: Buffer.from(await f.arrayBuffer()) },
      uploadedById: ctx.userId, uploadedVia: "PARTNER", visibility: "PARTNER_VISIBLE", note: String(fd.get("note") ?? "").trim() || null, allowedExts: UPLOAD_EXTS,
    });
    if (r.duplicate) return { ok: false, error: "相同檔案已存在" };
    await logAudit(ctx.userId, "UPLOAD", "DistributorDocument", r.id, { type, version: r.version, name: f.name.slice(0, 120) }, ctx.distributorId);
    revalidatePath(`/partner/${code}/documents`);
    return { ok: true, message: `已上傳（版本 v${r.version}）` };
  } catch (e) { return fail(e); }
}

/** 下單試算：只回傳該代理商自己的單價與小計；價格一律伺服器端計算 */
export async function quoteOrderAction(code: string, input: unknown) {
  try {
    const ctx = await requirePartner(code);
    return { ok: true as const, ...(await quoteOrder(ctx, input)) };
  } catch (e) { const r = fail(e); return { ok: false as const, error: r.ok ? "" : r.error }; }
}
/** 送出訂單：client 傳入的任何價格欄位都被 zod 丟棄，伺服器重新計算 */
export async function submitOrderAction(code: string, input: unknown): Promise<PartnerResult & { id?: string }> {
  try {
    const ctx = await requirePartner(code);
    const o = await createOrder(ctx, input);
    revalidatePath(`/partner/${code}`, "layout");
    return { ok: true, message: o.status === "DIST_REVIEW" ? `訂單 ${o.number} 已送出，待貴公司主管核准` : `訂單 ${o.number} 已送出，待原廠業務確認`, id: o.id };
  } catch (e) { return fail(e); }
}
/** 代理商主管核准自家訂單（第一關）→ 送交原廠業務 */
export async function distApproveOrderAction(code: string, id: string): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    await distApproveOrder(ctx, id);
    revalidatePath(`/partner/${code}`, "layout");
    return { ok: true, message: "已核准，訂單已送交原廠業務" };
  } catch (e) { return fail(e); }
}
export async function distRejectOrderAction(code: string, id: string, fd: FormData): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    await distRejectOrder(ctx, id, String(fd.get("reason") ?? ""));
    revalidatePath(`/partner/${code}`, "layout");
    return { ok: true, message: "已退回給下單人員" };
  } catch (e) { return fail(e); }
}
export async function partnerMarkAllReadAction(code: string): Promise<void> {
  const ctx = await requirePartner(code);
  await markAllRead(ctx.userId);
  revalidatePath(`/partner/${code}`, "layout");
}

export async function partnerLogout(code: string) {
  await partnerEnd(code, "/login");
}
export async function partnerIdleLogout(code: string) {
  await partnerEnd(code, "/login?reason=idle");
}
async function partnerEnd(code: string, tail: string): Promise<never> {
  const token = await readSessionToken("PARTNER");
  await destroySession(token, "PARTNER");
  await clearAuthCookies("PARTNER");
  redirect(`/partner/${/^[A-Za-z0-9_-]{1,40}$/.test(code) ? code : "x"}${tail}`);
}

// ---- 帳號安全 ----
export async function partnerBeginMfa(code: string) {
  const c = await requirePartner(code, { allowMustChange: true });
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  return beginEnroll(c.userId, "PARTNER");
}
export async function partnerConfirmMfa(code: string, otp: string) {
  const c = await requirePartner(code, { allowMustChange: true });
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  const r = await confirmEnroll({ realm: "PARTNER", userId: c.userId, code: String(otp).slice(0, 10), ip: await clientIp(), fromLogin: false });
  return "error" in r ? { error: r.error } : { codes: r.codes };
}
export async function partnerRegen(code: string, otp: string) {
  const c = await requirePartner(code, { allowMustChange: true });
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  return regenerateBackupCodes(c.userId, String(otp).slice(0, 10));
}
export async function partnerChangePw(code: string, cur: string, next: string) {
  const c = await requirePartner(code, { allowMustChange: true });
  if (demoMode()) return { error: DEMO_MODE_SECURITY_MSG };
  return changePassword(c.userId, String(cur).slice(0, 200), String(next).slice(0, 200), c.sid);
}


export async function parsePartnerTabularAction(code: string, fd: FormData): Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }> {
  await requirePartner(code);
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "請選擇檔案" };
  return parseUploadedTable(file);
}

export async function importPosRecordsAction(code: string, records: { distributor?: string; customer: string; model: string; qty: string; saleDate: string }[]): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    const r = await importPosRecords(ctx, records);
    if (!r.ok) return { ok: false, error: `仍有 ${r.totalErrors} 筆無法寫入，請回到預覽修正`, errors: r.errors, totalErrors: r.totalErrors };
    revalidatePath(`/partner/${code}/pos`);
    return { ok: true, message: `已匯入 ${r.count} 筆 POS` };
  } catch (e) { return fail(e); }
}

export async function submitRegistrationsBatchAction(code: string, records: Record<string, string>[]): Promise<PartnerResult> {
  try {
    const ctx = await requirePartner(code);
    if (!records.length) return { ok: false, error: "沒有可送出的列" };
    if (records.length > 200) return { ok: false, error: "一次最多 200 筆報備" };
    let ok = 0, dups = 0, firstOk = "";
    const errors: { row: number; reason: string }[] = [];
    for (let i = 0; i < records.length; i++) {
      try {
        const r = await createRegistration(ctx, records[i], { silent: true });
        ok++;
        if (!firstOk) firstOk = String(records[i]?.nameEn ?? "");
        if (r.dup) dups++;
      } catch (e) {
        errors.push({ row: i + 1, reason: e instanceof Error ? e.message : "送出失敗" });
      }
    }
    revalidatePath(`/partner/${code}/registrations`);
    if (ok) await notifyRegistrationSubmitted(ctx.distributorId, ok, firstOk);
    if (!ok) return { ok: false, error: "全部列都未能送出", errors, totalErrors: errors.length };
    if (errors.length) return { ok: true, message: `已送出 ${ok} 筆（其中 ${dups} 筆疑似重複）；${errors.length} 筆失敗`, errors, totalErrors: errors.length };
    return { ok: true, dup: dups > 0, message: dups ? `已送出 ${ok} 筆，其中 ${dups} 筆疑似重複，將由業務確認` : `已送出 ${ok} 筆報備，目前狀態：待審` };
  } catch (e) { return fail(e); }
}
