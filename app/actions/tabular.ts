"use server";

import { requireSession } from "@/lib/session";
import { parseUploadedTable } from "@/lib/import/parse-upload";

export async function parseTabularFileAction(fd: FormData): Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }> {
  await requireSession();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "請選擇檔案" };
  return parseUploadedTable(file);
}
