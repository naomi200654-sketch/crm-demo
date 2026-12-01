"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/session";
import { fail } from "@/lib/form";
import { loadImportRows } from "@/lib/documents/import-source";
import { applyPlan, buildPlan } from "@/lib/documents/import";
import type { ActionResult } from "@/components/ui";

/** 「確認匯入」：伺服器端重新產生計畫（不信任 client 傳來的任何檔案清單），只有 ADMIN 可執行 */
export async function applyDocumentImport(fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireAdmin();
    if (fd.get("confirm") !== "yes") throw new Error("請勾選確認");
    const { rows, root } = await loadImportRows(String(fd.get("dir") ?? ""), String(fd.get("map") ?? ""));
    const { items } = await buildPlan(rows, root);
    const r = await applyPlan(items, s.userId);
    revalidatePath("/admin/document-import"); revalidatePath("/documents");
    return { ok: true, message: `已匯入 ${r.imported} 份、略過重複 ${r.duplicates} 份、失敗 ${r.failed.length} 份${r.failed.length ? `（${r.failed.map((f) => `${f.file}：${f.error}`).join("；")}）` : ""}` };
  } catch (e) { return fail(e); }
}
