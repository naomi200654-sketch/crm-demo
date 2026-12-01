/**
 * 歷史檔案批次匯入（CLI 與 /admin/document-import 共用）。
 * 流程：來源（inventory.csv 或 mapping.csv）→ buildPlan（預覽，不寫入）→ applyPlan（需明確確認才執行）。
 * 冪等：以 sha256 + distributor + type + period 去重。
 */
import { createHash } from "node:crypto";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { csvCell, parseCsv } from "@/lib/csv";
import { IMPORT_EXTS, MAX_UPLOAD_BYTES, fileExt, validateFileContent } from "@/lib/files/validate";
import { guessPeriod } from "@/lib/documents/period";
import { saveDocument } from "@/lib/documents/service";
import { DOC_TYPES, VISIBILITIES, validPeriod, type Visibility } from "@/lib/documents/types";

export const DEFAULT_IMPORT_ROOT = "/workspace/distributor-reports";
export const importRoot = () => path.resolve(process.env.DOC_IMPORT_ROOT || DEFAULT_IMPORT_ROOT);

/** inventory.csv 的 distributor 欄 → 代理商代碼（其餘依名稱） */
const CODE_MAP: Record<string, string> = { Hongshuo: "D-HS-TW", Lianxin: "D-LX-TW", Datong: "D-DT-TW", Nanhang: "D-NH-CN", Ruitong: "D-RT-CN", Huatuo: "D-HT-CN" }; // 示範站：虛構
const NAME_MAP: Record<string, string[]> = {}; // 示範站：不含真實代理商名稱
export const INTERNAL_KEY = "Internal_Vendor";

export type RawRow = {
  file: string; // 絕對路徑
  distributorKey: string; // 來源中的代理商標記（代碼/名稱）；Internal_Vendor = 內部
  type: string; period: string | null; periodPending: boolean; periodNote?: string;
  visibility: Visibility; note: string | null; metadata?: Record<string, unknown>;
  skip?: { status: Status; detail: string };
};
export type Status = "READY" | "SKIP_NO_ATTACHMENT" | "MISSING_DISTRIBUTOR" | "BAD_EXT" | "BAD_CONTENT" | "MISSING_FILE" | "BAD_PATH" | "BAD_PERIOD" | "BAD_TYPE" | "DUP_DB" | "DUP_BATCH";
export const STATUS_LABEL: Record<Status, string> = {
  READY: "可匯入", SKIP_NO_ATTACHMENT: "略過：無附件", MISSING_DISTRIBUTOR: "代理商不存在", BAD_EXT: "副檔名不允許", BAD_CONTENT: "內容檢查失敗",
  MISSING_FILE: "檔案不存在", BAD_PATH: "路徑不在允許範圍", BAD_PERIOD: "期間格式錯誤", BAD_TYPE: "類型不正確", DUP_DB: "已匯入過（略過）", DUP_BATCH: "本批重複（略過）",
};
export type PlanItem = RawRow & { status: Status; detail: string; distributorId: string | null; distributorLabel: string; sha256?: string; size?: number };

const ymd = (s: string | undefined) => (s ?? "").trim().slice(0, 10);

function mapType(key: string, reportType: string, filename: string): string {
  const rt = reportType.trim();
  if (rt === "POS" || rt === "DTS" || rt === "QBR") return rt;
  if (rt === "FCST") return key === INTERNAL_KEY ? "ROLLING_FCST" : "FCST";
  if (rt === "OTHER_market") return "MARKET";
  if (/doi|inventory|庫存|库存/i.test(rt + filename)) return "INVENTORY_DOI";
  if (rt === "QBR_minutes") {
    if (/sample request/i.test(filename)) return "OTHER";
    if (/spo|special price/i.test(filename)) return "SPO";
    return "MEETING";
  }
  return "OTHER";
}
/** 預設可見性：內部文件、特價(SPO)與會議/行動事項一律僅內部；其餘可由 mapping.csv 的 visibility 欄覆寫 */
const defaultVisibility = (key: string, type: string): Visibility => (key === INTERNAL_KEY || type === "SPO" || type === "MEETING" ? "INTERNAL_ONLY" : "PARTNER_VISIBLE");

/** 來源 A：inventory.csv */
export async function rowsFromInventory(inventoryPath: string): Promise<{ rows: RawRow[] }> {
  const table = parseCsv(await readFile(inventoryPath, "utf8"));
  const head = table[0].map((h) => h.trim());
  const col = (r: string[], name: string) => (r[head.indexOf(name)] ?? "").trim();
  if (!["distributor", "report_type", "download_status", "local_path"].every((h) => head.includes(h))) throw new Error("inventory.csv 欄位不符（需要 distributor, report_type, download_status, local_path…）");
  const rows: RawRow[] = table.slice(1).map((r) => {
    const key = col(r, "distributor"), rt = col(r, "report_type"), status = col(r, "download_status"), lp = col(r, "local_path");
    const filename = path.basename(lp || col(r, "attachment_filename"));
    const type = mapType(key, rt, filename);
    const g = guessPeriod(type, { period: col(r, "period"), filename, emailDate: col(r, "email_date") });
    const base: RawRow = {
      file: lp, distributorKey: key, type, period: g.period, periodPending: g.pending, periodNote: g.note,
      visibility: defaultVisibility(key, type), note: col(r, "notes") || null,
      metadata: {
        mailbox: col(r, "mailbox"), report_type: rt, original_period: col(r, "period"), email_date: col(r, "email_date"), sender_address: col(r, "sender_address"),
        sender_name: col(r, "sender_name"), subject: col(r, "subject"), message_id: col(r, "message_id"), internet_message_id: col(r, "internet_message_id"), attachment_filename: col(r, "attachment_filename"),
      },
    };
    if (status !== "ok" || !lp) base.skip = { status: "SKIP_NO_ATTACHMENT", detail: `download_status=${status || "（空）"}` };
    return base;
  });
  return { rows };
}

/** 來源 B：mapping.csv（file,distributorCode,type,period,note[,visibility]）；file 相對於 dir */
export async function rowsFromMapping(dir: string, mapPath: string): Promise<RawRow[]> {
  const table = parseCsv(await readFile(mapPath, "utf8"));
  const head = table[0].map((h) => h.trim());
  for (const h of ["file", "distributorCode", "type", "period", "note"]) if (!head.includes(h)) throw new Error(`mapping.csv 缺少欄位 ${h}`);
  const col = (r: string[], n: string) => (r[head.indexOf(n)] ?? "").trim();
  return table.slice(1).map((r) => {
    const type = col(r, "type").toUpperCase();
    const key = col(r, "distributorCode");
    const vis = col(r, "visibility").toUpperCase();
    const g = guessPeriod(type, { period: col(r, "period"), filename: path.basename(col(r, "file")) });
    const row: RawRow = {
      file: path.resolve(dir, col(r, "file")), distributorKey: key, type, period: g.period, periodPending: g.pending, periodNote: g.note,
      visibility: (VISIBILITIES as readonly string[]).includes(vis) ? (vis as Visibility) : defaultVisibility(key, type), note: col(r, "note") || null, metadata: { source: "mapping.csv" },
    };
    if (!(DOC_TYPES as readonly string[]).includes(type)) row.skip = { status: "BAD_TYPE", detail: `未知類型 ${type}` };
    else if (col(r, "period") && !g.period) row.skip = { status: "BAD_PERIOD", detail: "無法解析期間" };
    return row;
  });
}

/** 依路徑/檔名推測代理商：代碼、inventory 慣用資料夾名（Lianxin_CN 等）、名稱中的英文字詞；多個命中時用 cn/tw 線索收斂，仍不唯一則留白 */
function matchDistributor(hay: string, dists: { code: string; name: string }[]): { code: string } | undefined {
  const norm = hay.replace(/_/g, " ");
  const aliasCodes = Object.entries(CODE_MAP).filter(([k]) => norm.includes(k.toLowerCase().replace(/_/g, " "))).map(([, c]) => c.toLowerCase());
  let hits = dists.filter((d) => {
    const words = (d.name.match(/[A-Za-z]{4,}/g) ?? []).map((w) => w.toLowerCase()).filter((w) => !["limited", "company", "technology", "electronics", "corporation", "china", "taiwan", "test", "group", "trading", "international"].includes(w));
    return hay.includes(d.code.toLowerCase()) || aliasCodes.includes(d.code.toLowerCase()) || words.some((w) => hay.includes(w));
  });
  if (hits.length > 1) {
    const cn = /china|\bcn\b|大陸|大陆|中國|中国/.test(norm), tw = /taiwan|\btw\b|台灣|台湾/.test(norm);
    const narrowed = hits.filter((d) => (cn && /(_c|-cn|cn)$/i.test(d.code)) || (tw && /(_t|-tw|tw)$/i.test(d.code)));
    if (narrowed.length) hits = narrowed;
  }
  return hits.length === 1 ? hits[0] : undefined;
}

/** 來源 C：資料夾 + 檔名規則自動建議（dry-run；可輸出成 mapping 範本供確認） */
export async function suggestFromDir(dir: string): Promise<RawRow[]> {
  const files: string[] = [];
  const walk = async (d: string, depth = 0) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 4) await walk(p, depth + 1);
      else if (e.isFile() && !e.isSymbolicLink()) files.push(p);
    }
  };
  await walk(dir);
  const dists = await prisma.distributor.findMany({ select: { code: true, name: true } });
  return files.sort().map((f) => {
    const rel = path.relative(dir, f);
    const hay = rel.toLowerCase();
    const type = /rolling/i.test(hay) ? "ROLLING_FCST" : /fcst|forecast/i.test(hay) ? "FCST" : /\bdts\b|dts[_ -]/i.test(hay) ? "DTS" : /qbr/i.test(hay) ? "QBR" : /pos/i.test(hay) ? "POS" : /doi|inventory|庫存|库存/i.test(hay) ? "INVENTORY_DOI" : /\bspo\b|special price/i.test(hay) ? "SPO" : /market|市場|市场/i.test(hay) ? "MARKET" : /meeting|minutes|會議|会议/i.test(hay) ? "MEETING" : "OTHER";
    const hit = matchDistributor(hay, dists);
    const key = hit?.code ?? "";
    const g = guessPeriod(type, { filename: path.basename(f) });
    return { file: f, distributorKey: key, type, period: g.period, periodPending: true, periodNote: g.note ?? "依檔名規則建議", visibility: defaultVisibility(key, type), note: "（自動建議，待確認）", metadata: { source: "suggest" } };
  });
}

/** 預覽：不寫入資料庫、不複製檔案 */
export async function buildPlan(rows: RawRow[], root: string): Promise<{ items: PlanItem[]; stats: Record<string, number> }> {
  const realRoot = await realpath(root).catch(() => path.resolve(root));
  const dists = await prisma.distributor.findMany({ select: { id: true, code: true, name: true } });
  const resolveDist = (key: string): { id: string | null; label: string; found: boolean } => {
    if (key === INTERNAL_KEY) return { id: null, label: "（內部文件區）", found: true };
    const code = CODE_MAP[key] ?? key;
    let d = dists.find((x) => x.code.toLowerCase() === code.toLowerCase());
    if (!d && NAME_MAP[key]) d = dists.find((x) => NAME_MAP[key].some((n) => x.name.toLowerCase().includes(n.toLowerCase())));
    return d ? { id: d.id, label: `${d.name}（${d.code}）`, found: true } : { id: null, label: `${key}${CODE_MAP[key] ? `→${CODE_MAP[key]}` : ""}`, found: false };
  };

  const seen = new Set<string>();
  const items: PlanItem[] = [];
  for (const r of rows) {
    const dist = resolveDist(r.distributorKey);
    const mk = (status: Status, detail: string, extra: Partial<PlanItem> = {}): PlanItem => ({ ...r, status, detail, distributorId: dist.id, distributorLabel: dist.label, ...extra });
    if (r.skip) { items.push(mk(r.skip.status, r.skip.detail)); continue; }
    if (r.period && !validPeriod(r.period)) { items.push(mk("BAD_PERIOD", `期間 ${r.period} 格式錯誤`)); continue; }
    const ext = fileExt(r.file);
    if (!(IMPORT_EXTS as readonly string[]).includes(ext)) { items.push(mk("BAD_EXT", `不允許的副檔名 ${ext || "（無）"}`)); continue; }
    if (!dist.found) { items.push(mk("MISSING_DISTRIBUTOR", "資料庫尚無此代理商（待載入參考資料後再匯入）")); continue; }
    let real: string;
    try { real = await realpath(r.file); } catch { items.push(mk("MISSING_FILE", "找不到檔案")); continue; }
    if (!real.startsWith(realRoot + path.sep)) { items.push(mk("BAD_PATH", "檔案不在允許的匯入資料夾內")); continue; }
    const st = await stat(real);
    if (!st.isFile() || st.size > MAX_UPLOAD_BYTES) { items.push(mk("BAD_CONTENT", st.isFile() ? "檔案超過 20MB" : "不是檔案")); continue; }
    const buf = await readFile(real);
    const v = validateFileContent(r.file, buf, IMPORT_EXTS);
    if ("error" in v) { items.push(mk("BAD_CONTENT", v.error, { size: st.size })); continue; }
    const sha256 = createHash("sha256").update(buf).digest("hex");
    const k = `${dist.id ?? "internal"}|${r.type}|${r.period ?? ""}|${sha256}`;
    if (seen.has(k)) { items.push(mk("DUP_BATCH", "同一批已有相同檔案（同代理商/類型/期間）", { sha256, size: st.size })); continue; }
    seen.add(k);
    const dup = await prisma.distributorDocument.findFirst({ where: { distributorId: dist.id, type: r.type, period: r.period, sha256 }, select: { id: true } });
    items.push(dup ? mk("DUP_DB", "資料庫已有相同檔案", { sha256, size: st.size }) : mk("READY", r.periodPending ? `期間待確認（${r.periodNote ?? "推測"}）` : "OK", { sha256, size: st.size }));
  }
  const stats: Record<string, number> = { total: items.length };
  for (const i of items) stats[i.status] = (stats[i.status] ?? 0) + 1;
  stats.periodPending = items.filter((i) => i.status === "READY" && i.periodPending).length;
  stats.internalOnly = items.filter((i) => i.status === "READY" && i.visibility === "INTERNAL_ONLY").length;
  return { items, stats };
}

/** 實際寫入（只處理 READY；已存在者由 saveDocument 的 sha256 去重略過）。呼叫端必須已取得明確確認。 */
export async function applyPlan(items: PlanItem[], actorId: string): Promise<{ imported: number; duplicates: number; failed: { file: string; error: string }[] }> {
  let imported = 0, duplicates = 0;
  const failed: { file: string; error: string }[] = [];
  for (const i of items.filter((x) => x.status === "READY")) {
    try {
      const r = await saveDocument({
        distributorId: i.distributorId, type: i.type, period: i.period, periodPending: i.periodPending,
        file: { name: path.basename(i.file), buffer: await readFile(i.file) }, uploadedById: actorId, uploadedVia: "BULK_IMPORT",
        visibility: i.visibility, note: i.note, metadata: { ...i.metadata, periodNote: i.periodNote }, allowedExts: IMPORT_EXTS, skipDuplicate: true,
      });
      if (r.duplicate) duplicates++;
      else { imported++; await logAudit(actorId, "UPLOAD", "DistributorDocument", r.id, { via: "BULK_IMPORT", type: i.type, period: i.period, visibility: i.visibility }, i.distributorId); }
    } catch (e) {
      failed.push({ file: path.basename(i.file), error: e instanceof Error ? e.message : String(e) });
    }
  }
  await logAudit(actorId, "IMPORT", "DistributorDocument", "bulk", { imported, duplicates, failed: failed.length });
  return { imported, duplicates, failed };
}

export const PREVIEW_HEADERS = ["狀態", "說明", "代理商", "類型", "期間", "期間待確認", "可見性", "檔案", "大小", "sha256", "寄件者", "信件日期", "主旨"];
export function planToCsv(items: PlanItem[]): string {
  const rows = items.map((i) => [
    STATUS_LABEL[i.status], i.detail, i.distributorLabel, i.type, i.period ?? "", i.periodPending ? "是" : "", i.visibility, path.basename(i.file), i.size ?? "", i.sha256?.slice(0, 12) ?? "",
    String(i.metadata?.sender_address ?? ""), String(i.metadata?.email_date ?? ""), String(i.metadata?.subject ?? ""),
  ]);
  return "﻿" + [PREVIEW_HEADERS, ...rows].map((r) => r.map((c) => csvCell(c)).join(",")).join("\r\n") + "\r\n";
}
export function mappingTemplateCsv(items: PlanItem[], dir: string): string {
  const rows = items.map((i) => [path.relative(dir, i.file), i.distributorKey, i.type, i.period ?? "", i.note ?? "", i.visibility]);
  return "﻿" + [["file", "distributorCode", "type", "period", "note", "visibility"], ...rows].map((r) => r.map((c) => csvCell(c)).join(",")).join("\r\n") + "\r\n";
}
