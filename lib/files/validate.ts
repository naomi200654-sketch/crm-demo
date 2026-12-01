import { extname } from "node:path";
import { validateOoxml } from "./zipcheck";

/** 代理商/內部上傳允許的副檔名 */
export const UPLOAD_EXTS = [".xlsx", ".xls", ".csv", ".pdf"] as const;
/** 歷史檔案批次匯入再加 */
export const IMPORT_EXTS = [...UPLOAD_EXTS, ".pptx", ".docx", ".xlsm", ".doc", ".ppt"] as const;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const MIME: Record<string, string> = {
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
  ".xls": "application/vnd.ms-excel",
  ".csv": "text/csv",
  ".pdf": "application/pdf",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".ppt": "application/vnd.ms-powerpoint",
};

export function fileExt(name: string): string {
  return extname(name).toLowerCase();
}

/** CSV 必須是文字（無 NUL 與其他控制字元；編碼不限，CN 常見 GBK） */
function looksLikeText(buf: Buffer): boolean {
  const n = Math.min(buf.length, 65536);
  for (let i = 0; i < n; i++) {
    const c = buf[i];
    if (c === 0 || (c < 32 && c !== 9 && c !== 10 && c !== 13)) return false;
  }
  return true;
}

/** 副檔名 + magic bytes 驗證。回傳 { mime } 或 { error } */
export function validateFileContent(name: string, buf: Buffer, allowed: readonly string[]): { mime: string } | { error: string } {
  const ext = fileExt(name);
  if (!allowed.includes(ext)) return { error: `不允許的檔案類型（僅限 ${allowed.join(" ")}）` };
  if (buf.length === 0) return { error: "檔案是空的" };
  switch (ext) {
    case ".pdf":
      if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") return { error: "檔案內容不是 PDF" };
      break;
    case ".doc":
    case ".ppt":
      if (buf.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1") return { error: "檔案內容不是 Office 97-2003 檔" };
      break;
    case ".xls":
      if (buf.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1") return { error: "檔案內容不是 Excel 97-2003 檔" };
      break;
    case ".csv":
      if (!looksLikeText(buf)) return { error: "檔案內容不是 CSV 文字" };
      break;
    default: {
      const err = validateOoxml(buf, ext);
      if (err) return { error: err };
    }
  }
  return { mime: MIME[ext] };
}

/** 顯示/下載用檔名：移除路徑與控制字元 */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[\u0000-\u001f\u007f"]/g, "_").slice(0, 150) || "file";
}
