"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { IMPORT_TYPES, isImportType, runImportBuffer, type ImportType } from "@/lib/import/run";
import { MAX_IMPORT_BYTES } from "@/lib/import/table";
import { DEFAULT_TWD_USD } from "@/lib/import/normalize";
import type { ImportReport } from "@/lib/import/common";

export type DataImportResult =
  | { ok: false; error: string }
  | { ok: true; applied: boolean; type: ImportType; typeLabel: string; dryRunOnly: boolean; sheets: { name: string; rows: number }[]; sheet: string | null; headerRow: number | null; headerRows: number; fields: { key: string; label: string }[]; report: Omit<ImportReport, "conflicts" | "duplicates"> & { conflicts: ImportReport["conflicts"]; duplicates: ImportReport["duplicates"] } };

/** 預覽（dry-run）或確認匯入。檔案每次都重新上傳並在伺服器端重新解析，不信任 client 的任何計算結果。僅 ADMIN。 */
export async function dataImportAction(fd: FormData): Promise<DataImportResult> {
  try {
    const s = await requireAdmin();
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("請選擇檔案");
    if (file.size > MAX_IMPORT_BYTES) throw new Error("檔案超過 10MB 上限");
    if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error("只接受 .csv 或 .xlsx");
    const typeRaw = String(fd.get("type") ?? "");
    const type = typeRaw && isImportType(typeRaw) ? typeRaw : null;
    const apply = fd.get("mode") === "apply";
    if (apply && fd.get("confirm") !== "yes") throw new Error("請先勾選確認");
    const sheet = String(fd.get("sheet") ?? "").slice(0, 100) || undefined;
    const hr = Number(fd.get("headerRow") || 0);
    const headerRow = Number.isInteger(hr) && hr >= 1 && hr <= 200 ? hr : undefined;
    const headerRows = fd.get("twoRowHeader") === "1" ? 2 : fd.get("twoRowHeader") === "0" ? 1 : undefined;
    const override: Record<string, string> = {};
    for (const [k, v] of fd.entries()) {
      const m = /^map_(\d{1,3})$/.exec(k);
      if (m && typeof v === "string" && v !== "__auto") override[m[1]] = v.slice(0, 40);
    }
    const fxSetting = await prisma.setting.findUnique({ where: { key: "fx.twd_usd" } });
    const res = await runImportBuffer(prisma, file.name.slice(0, 160), Buffer.from(await file.arrayBuffer()), {
      type, sheet, headerRow, headerRows, override: Object.keys(override).length ? override : undefined,
      ctx: { actorId: s.userId, dryRun: !apply, includeWorkEmail: fd.get("includeWorkEmail") === "on", currency: fd.get("currency") === "TWD" ? "TWD" : "USD", fx: Number(fxSetting?.value) || DEFAULT_TWD_USD, distributorCode: String(fd.get("distributorCode") ?? "").slice(0, 20) || null, effectiveDate: String(fd.get("effectiveDate") ?? "").slice(0, 10) || null },
    });
    const def = IMPORT_TYPES[res.type];
    if (apply) { revalidatePath("/admin/import"); revalidatePath("/customers"); revalidatePath("/pricing"); }
    const known = new Set(def.catalogs.flatMap((c) => Object.keys(c)));
    if (res.layout) for (const [i, f] of Object.entries(res.layout.map)) if (!known.has(f)) delete res.layout.map[+i];
    return {
      ok: true, applied: apply && !res.report.dryRun, type: res.type, typeLabel: def.label, dryRunOnly: !!def.dryRunOnly, sheets: res.sheets,
      sheet: res.layout?.sheet ?? null, headerRow: res.layout?.headerRow ?? null, headerRows: res.layout?.headerRows ?? 1,
      fields: def.catalogs.flatMap((c) => Object.entries(c).map(([key, d]) => ({ key, label: d.label }))),
      report: { ...res.report, log: [], conflicts: res.report.conflicts.slice(0, 50), duplicates: res.report.duplicates.slice(0, 50), warnings: res.report.warnings.slice(0, 60), errors: res.report.errors.slice(0, 60) },
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "匯入失敗";
    if (/NEXT_REDIRECT/.test(msg)) throw e;
    return { ok: false, error: msg.slice(0, 300) };
  }
}

/** 管理者調整 TWD→USD 預算匯率（寫 Setting 與稽核） */
export async function saveFxRateAction(fd: FormData): Promise<{ ok: true; message?: string } | { ok: false; error: string }> {
  try {
    const s = await requireAdmin();
    const v = Number(String(fd.get("fx") ?? "").trim());
    if (!Number.isFinite(v) || v < 1 || v > 100) throw new Error("匯率需介於 1–100");
    const before = await prisma.setting.findUnique({ where: { key: "fx.twd_usd" } });
    await prisma.setting.upsert({ where: { key: "fx.twd_usd" }, create: { key: "fx.twd_usd", value: String(v), updatedById: s.userId }, update: { value: String(v), updatedById: s.userId } });
    await prisma.auditLog.create({ data: { userId: s.userId, action: "UPDATE", tableName: "Setting", recordId: "fx.twd_usd", detail: JSON.stringify({ before: before?.value ?? null, after: v }) } });
    revalidatePath("/admin/import");
    return { ok: true, message: `已更新為 ${v}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "儲存失敗";
    if (/NEXT_REDIRECT/.test(msg)) throw e;
    return { ok: false, error: msg };
  }
}
