import path from "node:path";
import { importRoot, rowsFromInventory, rowsFromMapping, suggestFromDir, type RawRow } from "@/lib/documents/import";

/** 網頁端：路徑一律限制在 DOC_IMPORT_ROOT 之內（不接受任意伺服器路徑） */
function within(root: string, rel: string): string {
  const p = path.resolve(root, rel);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error("路徑必須在匯入資料夾之內");
  return p;
}

export async function loadImportRows(dirRel: string, mapRel: string): Promise<{ rows: RawRow[]; root: string; mode: "inventory" | "mapping" | "suggest" }> {
  const root = importRoot();
  if (!dirRel.trim()) return { rows: (await rowsFromInventory(within(root, "inventory.csv"))).rows, root, mode: "inventory" };
  const dir = within(root, dirRel.trim());
  if (mapRel.trim()) return { rows: await rowsFromMapping(dir, within(root, mapRel.trim())), root: dir, mode: "mapping" };
  return { rows: await suggestFromDir(dir), root: dir, mode: "suggest" };
}
