/** 輕量 ZIP/OOXML 檢查：只讀中央目錄（不解壓），防止壓縮炸彈並驗證是否為真正的 Office 檔 */
export type ZipInfo = { entries: string[]; totalUncompressed: number };

export function readZipDirectory(buf: Buffer): ZipInfo | null {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  if (count > 20000) return null;
  const entries: string[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) return null;
    total += buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28), extraLen = buf.readUInt16LE(off + 30), cmtLen = buf.readUInt16LE(off + 32);
    entries.push(buf.subarray(off + 46, off + 46 + nameLen).toString("utf8"));
    off += 46 + nameLen + extraLen + cmtLen;
  }
  return { entries, totalUncompressed: total };
}

export const MAX_UNCOMPRESSED = 200 * 1024 * 1024;

const MAIN_PART: Record<string, string> = { ".xlsx": "xl/workbook.xml", ".xlsm": "xl/workbook.xml", ".docx": "word/document.xml", ".pptx": "ppt/presentation.xml" };

export function validateOoxml(buf: Buffer, ext: string): string | null {
  const z = readZipDirectory(buf);
  if (!z) return "檔案內容不是有效的 Office 檔（ZIP 結構不正確）";
  if (z.totalUncompressed > MAX_UNCOMPRESSED) return "壓縮檔解開後過大，已拒絕";
  if (!z.entries.includes("[Content_Types].xml") || !z.entries.includes(MAIN_PART[ext])) return "檔案內容與副檔名不符";
  return null;
}
