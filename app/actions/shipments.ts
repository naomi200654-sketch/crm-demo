"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import { importShipmentsCsv, importShipmentsRecords } from "@/lib/internal/shipments";
import { fileExt } from "@/lib/files/validate";
import type { PartnerResult } from "@/components/partner/forms";

export async function importShipmentsAction(fd: FormData): Promise<PartnerResult> {
  try {
    const s = await requireAdmin();
    const f = fd.get("file");
    if (!(f instanceof File)) return { ok: false, error: "請選擇 CSV 檔" };
    if (fileExt(f.name) !== ".csv") return { ok: false, error: "僅接受 .csv 檔" };
    if (f.size > 5 * 1024 * 1024) return { ok: false, error: "檔案超過 5MB 上限" };
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer()); } catch { return { ok: false, error: "CSV 請存成 UTF-8 編碼" }; }
    const r = await importShipmentsCsv(s.userId, text);
    if (!r.ok) return { ok: false, error: `整檔退回：共 ${r.totalErrors} 個問題`, errors: r.errors, totalErrors: r.totalErrors };
    revalidatePath("/distributors");
    return { ok: true, message: `已匯入 ${r.count} 筆出貨` };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_")) throw e;
    return { ok: false, error: e instanceof Error ? e.message : "發生未知錯誤" };
  }
}


export async function importShipmentsRecordsAction(records: { distributorCode: string; model: string; qty: string; shipDate: string }[]): Promise<PartnerResult> {
  try {
    const s = await requireAdmin();
    if (!records.length) return { ok: false, error: "沒有可匯入的列" };
    if (records.length > 20000) return { ok: false, error: "資料列數過多（上限 20000）" };
    const r = await importShipmentsRecords(s.userId, records);
    if (!r.ok) return { ok: false, error: `仍有 ${r.totalErrors} 個問題，請回到預覽修正`, errors: r.errors, totalErrors: r.totalErrors };
    revalidatePath("/distributors");
    revalidatePath("/admin/shipments");
    return { ok: true, message: `已匯入 ${r.count} 筆出貨` };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_")) throw e;
    return { ok: false, error: e instanceof Error ? e.message : "發生未知錯誤" };
  }
}
