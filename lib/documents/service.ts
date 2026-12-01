import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MAX_UPLOAD_BYTES, safeFileName, validateFileContent } from "@/lib/files/validate";
import { DOC_TYPES, validPeriod, type DocType, type Visibility } from "@/lib/documents/types";
import type { SessionUser } from "@/lib/scope";

/** 檔案實體位置：專案外部（STORAGE_DIR）或 ./storage（不在 public/ 之下，無法經靜態路徑存取） */
export const storageRoot = () => path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), "storage"));

function resolveStored(rel: string): string {
  const root = storageRoot();
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep)) throw new Error("檔案路徑不正確");
  return full;
}

export type SaveInput = {
  distributorId: string | null;
  type: string;
  period: string | null;
  periodPending?: boolean;
  file: { name: string; buffer: Buffer };
  uploadedById: string;
  uploadedVia: "PARTNER" | "INTERNAL" | "BULK_IMPORT";
  visibility: Visibility;
  note?: string | null;
  metadata?: unknown;
  allowedExts: readonly string[];
  /** 相同 distributor+type+period+sha256 已存在時：true=略過（匯入冪等），false=拒絕 */
  skipDuplicate?: boolean;
};

export type SaveResult = { id: string; version: number; duplicate: false } | { id: string; duplicate: true };

/** 驗證（副檔名+magic bytes+大小）→ 計算 sha256 → 自動遞增版本 → 隨機檔名寫入 → 建立紀錄 */
export async function saveDocument(i: SaveInput): Promise<SaveResult> {
  if (!(DOC_TYPES as readonly string[]).includes(i.type)) throw new Error("文件類型不正確");
  if (i.period !== null && !validPeriod(i.period)) throw new Error("期間格式需為 YYYY-MM、YYYY-Qn 或 YYYY-Www");
  if (i.visibility !== "INTERNAL_ONLY" && i.distributorId === null) throw new Error("代理商可見的文件必須指定代理商");
  if (i.file.buffer.length > MAX_UPLOAD_BYTES) throw new Error("檔案超過 20MB 上限");
  const v = validateFileContent(i.file.name, i.file.buffer, i.allowedExts);
  if ("error" in v) throw new Error(v.error);
  const sha256 = createHash("sha256").update(i.file.buffer).digest("hex");

  const same = { distributorId: i.distributorId, type: i.type, period: i.period };
  const dup = await prisma.distributorDocument.findFirst({ where: { ...same, sha256 }, select: { id: true } });
  if (dup) {
    if (i.skipDuplicate) return { id: dup.id, duplicate: true };
    throw new Error("相同內容的檔案已在此類型與期間中上傳過");
  }

  const rel = path.join(i.distributorId ? path.join("distributors", i.distributorId) : "internal", `${randomBytes(18).toString("hex")}.dat`);
  const full = resolveStored(rel);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, i.file.buffer, { mode: 0o600 });
  try {
    const row = await prisma.$transaction(async (tx) => {
      const max = await tx.distributorDocument.aggregate({ where: same, _max: { version: true } });
      return tx.distributorDocument.create({
        data: {
          ...same, periodPending: !!i.periodPending, version: (max._max.version ?? 0) + 1,
          originalName: safeFileName(i.file.name), storedPath: rel, size: i.file.buffer.length, sha256, mime: v.mime,
          uploadedById: i.uploadedById, uploadedVia: i.uploadedVia, visibility: i.visibility,
          note: i.note ? i.note.slice(0, 500) : null, metadata: i.metadata === undefined ? null : JSON.stringify(i.metadata),
        },
        select: { id: true, version: true },
      });
    });
    return { ...row, duplicate: false };
  } catch (e) {
    await unlink(full).catch(() => {});
    throw e;
  }
}

// ---------- 代理商入口：只看自己的、且只看 PARTNER_VISIBLE ----------
const PARTNER_DOC_SELECT = { id: true, type: true, period: true, periodPending: true, version: true, originalName: true, size: true, uploadedVia: true, note: true, createdAt: true } satisfies Prisma.DistributorDocumentSelect;

export const partnerDocWhere = (ctx: { distributorId: string }): Prisma.DistributorDocumentWhereInput => ({ distributorId: ctx.distributorId, visibility: "PARTNER_VISIBLE" });

export function listPartnerDocuments(ctx: { distributorId: string }) {
  return prisma.distributorDocument.findMany({ where: partnerDocWhere(ctx), orderBy: [{ type: "asc" }, { period: "desc" }, { version: "desc" }], select: PARTNER_DOC_SELECT });
}
/** 下載用：一律以 where { id, distributorId, visibility } 查詢，查不到＝404 */
export function getPartnerDocument(ctx: { distributorId: string }, id: string) {
  return prisma.distributorDocument.findFirst({ where: { id, ...partnerDocWhere(ctx) }, select: { id: true, originalName: true, storedPath: true, size: true, type: true, period: true } });
}

// ---------- 內部：ADMIN/MANAGER 全部；REP 只看自己負責（Distributor.ownerId）的代理商 ----------
export function internalDocWhere(s: SessionUser): Prisma.DistributorDocumentWhereInput {
  if (s.role === "ADMIN" || s.role === "MANAGER") return {};
  if (s.role === "REP") return { distributor: { ownerId: s.userId } }; // 無代理商的內部文件對 REP 不可見
  return { id: "__none__" };
}
export function getInternalDocument(s: SessionUser, id: string) {
  return prisma.distributorDocument.findFirst({
    where: { AND: [{ id }, internalDocWhere(s)] },
    select: { id: true, originalName: true, storedPath: true, size: true, type: true, period: true, distributorId: true, visibility: true },
  });
}

/** 串流下載（Content-Disposition: attachment；不信任儲存的 MIME，以 octet-stream 送出） */
export function streamDocument(doc: { originalName: string; storedPath: string; size: number }): Response {
  const stream = Readable.toWeb(createReadStream(resolveStored(doc.storedPath))) as unknown as ReadableStream;
  const name = safeFileName(doc.originalName);
  return new Response(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(doc.size),
      "Content-Disposition": `attachment; filename="download${path.extname(name).replace(/[^.\w]/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
