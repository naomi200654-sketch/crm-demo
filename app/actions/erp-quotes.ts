"use server";

import path from "node:path";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { seesAll, PermissionError } from "@/lib/scope";
import { fail } from "@/lib/form";
import { parseUploadedTable } from "@/lib/import/parse-upload";
import { importErpQuotes, runPickup, setSetting, PICKUP_DIR_KEY, type ImportReport } from "@/lib/erp-quotes/service";

async function requireQuoteAdmin() {
  const s = await requireSession();
  if (!seesAll(s)) throw new PermissionError("只有主管或管理者可以匯入 ERP 報價單");
  return s;
}

export type QuoteImportResult = { ok: true; report: ImportReport } | { ok: false; error: string };

/** 上傳 ERP 報價單匯出檔：dryRun=1 只預覽（含重複清單），dryRun=0 寫入 */
export async function importErpQuotesAction(fd: FormData): Promise<QuoteImportResult> {
  try {
    const s = await requireQuoteAdmin();
    const f = fd.get("file");
    if (!(f instanceof File)) return { ok: false, error: "請選擇檔案" };
    const parsed = await parseUploadedTable(f);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const dryRun = String(fd.get("dryRun") ?? "1") !== "0";
    const r = await importErpQuotes(parsed.rows, { dryRun, userId: s.userId, source: "IMPORT", fileName: f.name });
    if (!dryRun) revalidatePath("/admin/erp-quotes");
    return { ok: true, report: r.report };
  } catch (e) { return fail(e); }
}

export async function setPickupDirAction(fd: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const s = await requireQuoteAdmin();
    if (s.role !== "ADMIN") throw new PermissionError("只有系統管理者可以設定撿檔資料夾");
    const raw = fd.get("dir");
    const dir = (typeof raw === "string" ? raw : "").trim().slice(0, 300);
    if (dir && (!dir.startsWith("/") || dir.split("/").includes("..") || path.resolve(dir) !== dir.replace(/\/+$/, ""))) throw new Error("請輸入伺服器上的絕對路徑（例如 /srv/erp-export/quotes），不可含 ..");
    await setSetting(PICKUP_DIR_KEY, dir, s.userId);
    revalidatePath("/admin/erp-quotes");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function runPickupAction(): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  try {
    const s = await requireQuoteAdmin();
    const r = await runPickup(s.userId);
    if (!r.ok) return { ok: false, error: r.error };
    revalidatePath("/admin/erp-quotes");
    return { ok: true, message: r.files.length ? r.files.map((f) => `${f.file}：新增 ${f.created}、更新 ${f.updated}、錯誤 ${f.errors}、略過舊資料 ${f.skippedOld}`).join("；") : "沒有新的檔案" };
  } catch (e) { return fail(e); }
}
