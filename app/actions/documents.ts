"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { scope } from "@/lib/scope";
import { fail } from "@/lib/form";
import { saveDocument } from "@/lib/documents/service";
import { UPLOAD_EXTS } from "@/lib/files/validate";
import { DOC_TYPES, VISIBILITIES, type Visibility } from "@/lib/documents/types";
import { PermissionError } from "@/lib/scope";
import type { ActionResult } from "@/components/ui";

/**
 * 內部人員上傳：distributorId 為空 = 內部文件區（只有 ADMIN/MANAGER，強制 INTERNAL_ONLY）。
 * 指定代理商時須在自己的範圍內（REP 只能上傳自己負責的代理商），可選擇 PARTNER_VISIBLE 或 INTERNAL_ONLY。
 */
export async function uploadInternalDocument(distributorId: string | null, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    const f = fd.get("file");
    if (!(f instanceof File)) throw new Error("請選擇檔案");
    const type = String(fd.get("type") ?? "");
    if (!(DOC_TYPES as readonly string[]).includes(type)) throw new Error("請選擇文件類型");
    let visibility = String(fd.get("visibility") ?? "PARTNER_VISIBLE") as Visibility;
    if (!(VISIBILITIES as readonly string[]).includes(visibility)) throw new Error("可見性不正確");
    let did: string | null = null;
    if (distributorId) {
      const d = await prisma.distributor.findFirst({ where: { AND: [{ id: String(distributorId).slice(0, 40) }, scope.distributor(s)] }, select: { id: true } });
      if (!d) throw new PermissionError("找不到資料或無權存取");
      did = d.id;
    } else {
      if (s.role !== "ADMIN" && s.role !== "MANAGER") throw new PermissionError();
      visibility = "INTERNAL_ONLY";
    }
    const period = String(fd.get("period") ?? "").trim();
    const r = await saveDocument({
      distributorId: did, type, period: period || null, file: { name: f.name, buffer: Buffer.from(await f.arrayBuffer()) },
      uploadedById: s.userId, uploadedVia: "INTERNAL", visibility, note: String(fd.get("note") ?? "").trim() || null, allowedExts: UPLOAD_EXTS,
    });
    if (r.duplicate) throw new Error("相同檔案已存在");
    await logAudit(s.userId, "UPLOAD", "DistributorDocument", r.id, { type, version: r.version, visibility, name: f.name.slice(0, 120) }, did);
    revalidatePath("/documents");
    if (did) revalidatePath(`/distributors/${did}`);
    return { ok: true, message: `已上傳（版本 v${r.version}）` };
  } catch (e) { return fail(e); }
}
