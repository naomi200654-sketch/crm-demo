import fs from "node:fs";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { normalizeName } from "@/lib/customer-match";
import { parseUploadedTable } from "@/lib/import/parse-upload";
import { roundUnitPrice } from "@/lib/format";
import { dedupeQuotes, filterNewerThan, matchQuote, parseQuoteRows, type DupReport, type ParsedQuote, type QuoteCandidate, type RowError } from "@/lib/erp-quotes/core";

/**
 * ERP 報價單號（2026-12-02 會議）：
 * - 原廠 ERP 匯出既有報價單（CSV / Excel）→ 這裡匯入，重複以「最新為主」，並產生重複清單供人工確認。
 * - 每日撿檔：IT 每天把新報價匯出到固定資料夾（ERP_QUOTE_DIR），本系統只匯入「建立日期晚於上次匯入」的報價。
 * - 下單時依「代理商 + 終端客戶 + 料號」先找 SPO 報價，沒有再找 Price Book 報價；到期（約 3 年）的報價不可用。
 * - 報價單號只在內部顯示（代理商一律不可見）。
 */
type Db = PrismaClient | Prisma.TransactionClient;

export const WATERMARK_KEY = "erpQuote.watermark"; // 最近一次撿檔匯入的最大建立日期（ISO）
export const PICKUP_DIR_KEY = "erpQuote.pickupDir"; // 撿檔資料夾（可由環境變數 ERP_QUOTE_DIR 覆寫）
export const LAST_PICKUP_KEY = "erpQuote.lastPickupAt";

const DAY = 86_400_000;

/** 為每一行明細比對報價單（交易內使用；不拋錯，找不到回 NONE） */
export async function matchQuotesForLines(db: Db, distributorId: string, lines: { productId: string; customerId: string | null; unitPrice: number }[], date: Date) {
  const pids = [...new Set(lines.map((l) => l.productId))];
  const rows = pids.length ? await db.erpQuote.findMany({
    where: {
      isActive: true, productId: { in: pids },
      createdDate: { lte: new Date(date.getTime() + DAY) }, expiryDate: { gte: new Date(date.getTime() - DAY) },
      OR: [{ kind: "SPO", distributorId }, { kind: "PB", OR: [{ distributorId }, { distributorId: null, distributorCode: null }] }],
    },
    select: { id: true, quoteNo: true, kind: true, distributorId: true, customerId: true, productId: true, unitPrice: true, createdDate: true, expiryDate: true },
  }) : [];
  const cands: QuoteCandidate[] = rows.filter((r) => r.productId).map((r) => ({ ...r, kind: r.kind === "SPO" ? "SPO" : "PB", productId: r.productId! }));
  return lines.map((l) => matchQuote({ distributorId, customerId: l.customerId, productId: l.productId, unitPrice: l.unitPrice, date }, cands));
}

export type ImportReport = {
  totalRows: number; parsed: number; errors: RowError[];
  inFileDuplicates: { key: string; kept: string; dropped: string[]; reason: string }[];
  created: number; updated: number; skippedOld: number;
  supersededInDb: number;
  unresolved: { rowNo: number; quoteNo: string; what: string }[];
  dryRun: boolean;
};

const tpDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(d);
const fmtQ = (q: ParsedQuote) => `${q.quoteNo}｜${q.productModel}｜${q.customerName ?? "—"}｜${tpDay(q.createdDate)}｜US$${roundUnitPrice(q.unitPrice).toFixed(2)}`;
const dupSummary = (r: DupReport) => r.map((d) => ({ key: d.key, kept: fmtQ(d.kept), dropped: d.dropped.map(fmtQ), reason: d.reason }));

/** Excel 日期儲存格若帶時間（ISO）只取日期 */
const normCell = (v: string) => (/^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : v);

/**
 * 匯入報價單列（rows[0] 為表頭）。dryRun 只回報不寫入。
 * watermark 不為 null 時只匯入建立日期晚於 watermark 的報價（每日撿檔用）。
 */
export async function importErpQuotes(rows: string[][], opts: { dryRun: boolean; userId: string; source: "IMPORT" | "PICKUP"; fileName?: string; watermark?: Date | null }) {
  const { quotes, errors } = parseQuoteRows(rows.map((r) => r.map(normCell)));
  const fresh = opts.watermark !== undefined ? filterNewerThan(quotes, opts.watermark ?? null) : quotes;
  const { kept, report } = dedupeQuotes(fresh);
  const rep: ImportReport = { totalRows: Math.max(0, rows.length - 1), parsed: quotes.length, errors, inFileDuplicates: dupSummary(report), created: 0, updated: 0, skippedOld: quotes.length - fresh.length, supersededInDb: 0, unresolved: [], dryRun: opts.dryRun };

  // 主檔對應：代理商代號（code / ERP 客戶代號）、料號、終端客戶（限該代理商名下，名稱正規化比對，含別名）
  const [dists, prods] = await Promise.all([
    prisma.distributor.findMany({ select: { id: true, code: true, erpCustomerCode: true } }),
    prisma.product.findMany({ select: { id: true, model: true } }),
  ]);
  const dMap = new Map<string, string>();
  for (const d of dists) { dMap.set(d.code.toUpperCase(), d.id); if (d.erpCustomerCode) dMap.set(d.erpCustomerCode.toUpperCase(), d.id); }
  const pMap = new Map(prods.map((p) => [p.model.toUpperCase(), p.id]));
  const distIds = [...new Set(kept.map((q) => (q.distributorCode ? dMap.get(q.distributorCode.toUpperCase()) : undefined)).filter((x): x is string => !!x))];
  const custs = distIds.length ? await prisma.customer.findMany({ where: { distributorId: { in: distIds } }, select: { id: true, name: true, nameZh: true, distributorId: true, aliases: { select: { alias: true } } } }) : [];
  const cMap = new Map<string, string>(); // distributorId|normalized → customerId
  for (const c of custs) for (const n of [c.name, c.nameZh, ...c.aliases.map((a) => a.alias)]) if (n) { const k = normalizeName(n); if (k) cMap.set(`${c.distributorId}|${k}`, c.id); }

  const resolved = kept.map((q) => {
    const distributorId = q.distributorCode ? dMap.get(q.distributorCode.toUpperCase()) ?? null : null;
    const productId = pMap.get(q.productModel.toUpperCase()) ?? null;
    const customerId = q.customerName && distributorId ? cMap.get(`${distributorId}|${normalizeName(q.customerName)}`) ?? null : null;
    const miss: string[] = [];
    if (!productId) miss.push(`料號 ${q.productModel}`);
    if (q.distributorCode && !distributorId) miss.push(`代理商代號 ${q.distributorCode}`);
    if (q.kind === "SPO" && q.customerName && !customerId) miss.push(`終端客戶 ${q.customerName}`);
    if (q.kind === "SPO" && !q.distributorCode) miss.push("SPO 缺代理商代號");
    if (miss.length) rep.unresolved.push({ rowNo: q.rowNo, quoteNo: q.quoteNo, what: miss.join("、") });
    // 主檔沒對上的報價先存但不啟用，避免被當成通用 PB 或誤停用其他報價
    const usable = !!productId && (!q.distributorCode || !!distributorId) && (q.kind !== "SPO" || (!!distributorId && !!customerId));
    return { q, distributorId, productId, customerId, usable };
  });

  if (!opts.dryRun) {
    const batch = await prisma.importBatch.create({ data: { kind: "erp-quotes", fileName: opts.fileName?.slice(0, 200) ?? null, dryRun: false, createdById: opts.userId }, select: { id: true } });
    for (const r of resolved) {
      const key = { quoteNo: r.q.quoteNo, productModelRaw: r.q.productModel, customerNameRaw: r.q.customerName ?? "", distributorKey: r.q.distributorCode ?? "" };
      const data = {
        kind: r.q.kind, distributorId: r.distributorId, distributorCode: r.q.distributorCode, customerId: r.customerId, productId: r.productId,
        unitPrice: roundUnitPrice(r.q.unitPrice), currency: "USD", createdDate: r.q.createdDate, expiryDate: r.q.expiryDate, isActive: r.usable, supersededById: null, source: opts.source, importBatchId: batch.id,
      };
      const ex = await prisma.erpQuote.findUnique({ where: { quoteNo_productModelRaw_customerNameRaw_distributorKey: key }, select: { id: true } });
      const row = ex ? await prisma.erpQuote.update({ where: { id: ex.id }, data, select: { id: true } }) : await prisma.erpQuote.create({ data: { ...key, ...data }, select: { id: true } });
      if (ex) rep.updated++; else rep.created++;
      // 資料庫內同一比對鍵的較舊報價 → 停用（以最新為主）
      if (r.usable) {
        const s = await prisma.erpQuote.updateMany({
          where: { id: { not: row.id }, isActive: true, kind: r.q.kind, productId: r.productId, distributorId: r.distributorId, customerId: r.customerId, OR: [{ createdDate: { lt: r.q.createdDate } }, { createdDate: r.q.createdDate, quoteNo: { lt: r.q.quoteNo } }] },
          data: { isActive: false, supersededById: row.id },
        });
        rep.supersededInDb += s.count;
        // 反向：資料庫已有更新的同鍵報價 → 這筆舊的直接標為停用
        const newer = await prisma.erpQuote.findFirst({ where: { id: { not: row.id }, isActive: true, kind: r.q.kind, productId: r.productId, distributorId: r.distributorId, customerId: r.customerId, OR: [{ createdDate: { gt: r.q.createdDate } }, { createdDate: r.q.createdDate, quoteNo: { gt: r.q.quoteNo } }] }, select: { id: true } });
        if (newer) { await prisma.erpQuote.update({ where: { id: row.id }, data: { isActive: false, supersededById: newer.id } }); rep.supersededInDb++; }
      }
    }
    await prisma.importBatch.update({ where: { id: batch.id }, data: { report: JSON.stringify({ ...rep, errors: rep.errors.slice(0, 200), unresolved: rep.unresolved.slice(0, 200) }) } });
    await logAudit(opts.userId, "IMPORT", "ErpQuote", batch.id, { created: rep.created, updated: rep.updated, superseded: rep.supersededInDb, source: opts.source });
  }
  return { report: rep, maxCreated: fresh.reduce<Date | null>((m, q) => (!m || q.createdDate > m ? q.createdDate : m), null) };
}

export async function getSetting(key: string) { return (await prisma.setting.findUnique({ where: { key } }))?.value ?? null; }
export async function setSetting(key: string, value: string, userId?: string) {
  await prisma.setting.upsert({ where: { key }, create: { key, value, updatedById: userId ?? null }, update: { value, updatedById: userId ?? null } });
}

/** 撿檔資料夾：環境變數 ERP_QUOTE_DIR 優先，其次系統設定 */
export async function pickupDir(): Promise<string | null> {
  return process.env.ERP_QUOTE_DIR?.trim() || (await getSetting(PICKUP_DIR_KEY)) || null;
}

/**
 * 每日撿檔：讀資料夾內 *.csv / *.xlsx（修改時間晚於上次撿檔），只匯入建立日期晚於 watermark 的報價。
 * 檔案不搬移、不刪除（唯讀）。由 scripts/erp-quote-pickup.ts（pm2 cron）呼叫。
 */
export async function runPickup(userId: string, now = new Date()) {
  const dir = await pickupDir();
  if (!dir) return { ok: false as const, error: "尚未設定 ERP 報價撿檔資料夾（ERP_QUOTE_DIR）" };
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { ok: false as const, error: `找不到資料夾：${dir}` };
  const last = await getSetting(LAST_PICKUP_KEY);
  const since = last ? new Date(last) : new Date(0);
  const wmRaw = await getSetting(WATERMARK_KEY);
  // 本次執行固定使用開始時的 watermark；往前放寬 1 天，同一天的多個檔案／重跑都不會被略過（同鍵會以 upsert 更新，不重複）
  const wm0: Date | null = wmRaw ? new Date(new Date(wmRaw).getTime() - DAY) : null;
  let nextWm: Date | null = wmRaw ? new Date(wmRaw) : null;
  const files = fs.readdirSync(dir)
    .filter((f) => /\.(csv|xlsx)$/i.test(f) && !f.startsWith("~$") && !f.startsWith("."))
    .map((f) => { const p = path.join(dir, f); const st = fs.statSync(p); return { f, p, m: st.mtime, isFile: st.isFile() }; })
    .filter((x) => x.isFile && x.m > since).sort((a, b) => a.m.getTime() - b.m.getTime());
  const results: { file: string; created: number; updated: number; errors: number; skippedOld: number }[] = [];
  let lastOk = since, failed = false;
  for (const x of files) {
    let ok = false;
    try {
      const buf = fs.readFileSync(x.p);
      const parsed = await parseUploadedTable(new File([buf], x.f));
      if (parsed.ok) {
        const r = await importErpQuotes(parsed.rows, { dryRun: false, userId, source: "PICKUP", fileName: x.f, watermark: wm0 });
        if (r.maxCreated && (!nextWm || r.maxCreated > nextWm)) nextWm = r.maxCreated;
        results.push({ file: x.f, created: r.report.created, updated: r.report.updated, errors: r.report.errors.length, skippedOld: r.report.skippedOld });
        ok = true;
      }
    } catch { /* 單一檔案失敗不影響其他檔案 */ }
    if (!ok) { results.push({ file: x.f, created: 0, updated: 0, errors: 1, skippedOld: 0 }); failed = true; }
    // 只把「最後撿檔時間」推進到第一個失敗檔之前，失敗的檔案下次會重試
    if (ok && !failed) lastOk = x.m;
  }
  if (nextWm) await setSetting(WATERMARK_KEY, nextWm.toISOString(), userId);
  await setSetting(LAST_PICKUP_KEY, (files.length ? lastOk : now).toISOString(), userId);
  return { ok: true as const, dir, files: results };
}

/** 內部審核頁：手動修改某一行的報價單號（留稽核） */
export async function setLineQuoteNo(userId: string, lineId: string, quoteNo: string, distributorIdGuard: string) {
  const no = quoteNo.trim().slice(0, 40);
  const line = await prisma.distributorOrderLine.findFirst({ where: { id: lineId.slice(0, 40), order: { distributorId: distributorIdGuard } }, select: { id: true, quoteNo: true, orderId: true, productId: true } });
  if (!line) throw new Error("找不到此明細");
  const q = no ? await prisma.erpQuote.findFirst({ where: { quoteNo: no, productId: line.productId, OR: [{ distributorId: distributorIdGuard }, { distributorId: null, distributorCode: null }] }, orderBy: [{ isActive: "desc" }, { createdDate: "desc" }], select: { id: true } }) : null;
  await prisma.distributorOrderLine.update({ where: { id: line.id }, data: { quoteNo: no || null, erpQuoteId: q?.id ?? null, quoteMatch: no ? "MANUAL" : "NONE" } });
  await logAudit(userId, "UPDATE", "DistributorOrderLine", line.id, { field: "quoteNo", from: line.quoteNo, to: no || null }, distributorIdGuard);
}
