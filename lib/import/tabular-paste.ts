/**
 * 純前端可用的表格貼上／列解析（不依賴 Node API）。
 * 支援 Excel／Google Sheets 複製的 Tab 或逗號分隔，並自動判斷標題列。
 */
import { parseCsv } from "@/lib/csv";

export type ColumnDef = { key: string; label: string; aliases?: string[]; required?: boolean };

export function normalizeHeaderKey(h: string): string {
  return h.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

export function parseDelimitedText(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!t.trim()) return [];
  const first = (t.split("\n", 1)[0] ?? "");
  if (first.includes("\t")) {
    return t.split("\n")
      .map((line) => line.split("\t").map((c) => c.trim()))
      .filter((row) => row.some((c) => c !== ""));
  }
  return parseCsv(t).filter((row) => row.some((c) => String(c ?? "").trim() !== ""));
}

export function detectHeaderRow(row: string[], columns: ColumnDef[]): boolean {
  if (!row.length || !columns.length) return false;
  let hits = 0;
  for (const cell of row) {
    const k = normalizeHeaderKey(cell);
    if (!k) continue;
    if (columns.some((c) => matchesColumn(k, c))) hits++;
  }
  const need = columns.length === 1 ? 1 : Math.min(2, columns.length);
  return hits >= need;
}

export function matchesColumn(normalizedCell: string, col: ColumnDef): boolean {
  if (normalizeHeaderKey(col.key) === normalizedCell) return true;
  if (normalizeHeaderKey(col.label) === normalizedCell) return true;
  return (col.aliases ?? []).some((a) => normalizeHeaderKey(a) === normalizedCell);
}

export function mapRowToRecord(cells: string[], headers: string[] | null, columns: ColumnDef[]): Record<string, string> {
  const rec: Record<string, string> = {};
  if (headers && headers.some((h) => h.trim())) {
    const used = new Set<string>();
    headers.forEach((h, i) => {
      const k = normalizeHeaderKey(h);
      const col = columns.find((c) => !used.has(c.key) && matchesColumn(k, c));
      if (col) {
        used.add(col.key);
        rec[col.key] = (cells[i] ?? "").trim();
      }
    });
    columns.forEach((c, i) => {
      if (rec[c.key] === undefined) rec[c.key] = (cells[i] ?? "").trim();
    });
  } else {
    columns.forEach((c, i) => { rec[c.key] = (cells[i] ?? "").trim(); });
  }
  return rec;
}

export function ingestGrid(grid: string[][], columns: ColumnDef[]): {
  headerDetected: boolean;
  headers: string[] | null;
  records: Record<string, string>[];
} {
  if (!grid.length) return { headerDetected: false, headers: null, records: [] };
  const headerDetected = detectHeaderRow(grid[0], columns);
  const headers = headerDetected ? grid[0].map((h) => h.trim()) : null;
  const body = headerDetected ? grid.slice(1) : grid;
  return { headerDetected, headers, records: body.map((r) => mapRowToRecord(r, headers, columns)) };
}

export function recordsToCsv(records: Record<string, string>[], columns: ColumnDef[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const header = columns.map((c) => c.label).join(",");
  const lines = records.map((r) => columns.map((c) => esc((r[c.key] ?? "").trim())).join(","));
  return "\uFEFF" + [header, ...lines].join("\n") + (lines.length ? "\n" : "");
}

export function csvFileFromRecords(records: Record<string, string>[], columns: ColumnDef[], name = "paste.csv"): File {
  return new File([recordsToCsv(records, columns)], name, { type: "text/csv;charset=utf-8" });
}
