/**
 * 伺服器端解析上傳的 .xlsx / .csv（exceljs + papaparse）。舊版 .xls 請另存為 xlsx/csv。
 * 僅回傳字串格，不含業務驗證。
 */
import ExcelJS from "exceljs";
import { parseCsv } from "@/lib/csv";

export const TABULAR_MAX_BYTES = 8 * 1024 * 1024;
export const TABULAR_MAX_ROWS = 5000;
export const TABULAR_MAX_COLS = 80;

function cellText(v: unknown): string {
  if (v == null || v === "") return "";
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, "0");
    const d = String(v.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof v === "object" && v && "text" in (v as object)) return String((v as { text: string }).text ?? "").trim();
  if (typeof v === "object" && v && "result" in (v as object)) return cellText((v as { result: unknown }).result);
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return String(v).trim();
}

export async function parseUploadedTable(file: File): Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }> {
  if (file.size > TABULAR_MAX_BYTES) return { ok: false, error: `檔案超過 ${Math.round(TABULAR_MAX_BYTES / 1024 / 1024)}MB 上限` };
  const name = file.name.toLowerCase();
  if (name.endsWith(".xls") && !name.endsWith(".xlsx")) {
    return { ok: false, error: "舊版 .xls 請另存為 .xlsx 或 .csv 後再上傳" };
  }
  if (name.endsWith(".xlsx")) {
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
      const ws = wb.worksheets.find((s) => s.state !== "hidden") ?? wb.worksheets[0];
      if (!ws) return { ok: false, error: "Excel 檔沒有工作表" };
      const rows: string[][] = [];
      let tooMany = false;
      ws.eachRow({ includeEmpty: false }, (row) => {
        if (tooMany) return;
        const cells: string[] = [];
        const n = Math.min(Math.max(row.cellCount, 1), TABULAR_MAX_COLS);
        for (let i = 1; i <= n; i++) cells.push(cellText(row.getCell(i).value));
        if (cells.some((c) => c !== "")) rows.push(cells);
        if (rows.length > TABULAR_MAX_ROWS) tooMany = true;
      });
      if (tooMany) return { ok: false, error: `列數超過 ${TABULAR_MAX_ROWS} 列上限` };
      return { ok: true, rows };
    } catch {
      return { ok: false, error: "無法解析 Excel 檔，請確認為有效的 .xlsx" };
    }
  }
  if (name.endsWith(".csv") || name.endsWith(".txt") || file.type.includes("csv") || file.type.includes("text")) {
    const text = await file.text();
    const rows = parseCsv(text).filter((r) => r.some((c) => String(c ?? "").trim() !== ""));
    if (rows.length > TABULAR_MAX_ROWS) return { ok: false, error: `列數超過 ${TABULAR_MAX_ROWS} 列上限` };
    return { ok: true, rows };
  }
  return { ok: false, error: "請上傳 .xlsx 或 .csv 檔" };
}
