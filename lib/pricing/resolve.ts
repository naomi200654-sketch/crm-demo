/**
 * 價格解析（純函式 + DB 包裝）。
 *
 * 代理商進貨價 = 有效且已核准的 SPO 新 Cost，否則當期 Price Book 的 Disty Cost。
 * <1Ku / 1–10Ku / 11–30Ku 是「對終端的參考價」（依數量級距選取，僅內部報價參考，不回傳代理商）。
 * 級距邊界：qty ≤ 999 → <1Ku；1,000–10,000 → 1–10Ku；10,001–30,000 → 11–30Ku；> 30,000 沿用 11–30Ku 並標註。
 * 日期一律以 Asia/Taipei 的「日」比較（validTo 含當日）。
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type PriceSource = "SPO" | "PB";
export type ResolvedPrice = {
  unitPrice: number;
  source: PriceSource;
  priceBookVersion: string;
  spoId?: string;
  tierLabel: string;
  /** 對終端參考價（內部報價用；代理商端絕不回傳） */
  endCustomerRef: number | null;
};

export type SpoCandidate = {
  id: string; distributorId: string; customerId: string | null; productId: string;
  /** 原文終端客戶名：有原文但沒對到客戶主檔時，SPO 不可當成通用特價（避免客戶專屬價套到所有客戶） */
  customerNameRaw?: string | null;
  newCost: number; validFrom: Date; validTo: Date | null; status: string;
  minQty: number | null; maxQty: number | null; approvedQty: number | null; usedQty: number;
};
export type BookEntry = { distyCost: number; priceLt1k: number | null; price1to10k: number | null; price11to30k: number | null };
export type BookCandidate = { id: string; name: string; kind: string; status: string; effectiveDate: Date; entry: BookEntry | null };

export class PriceError extends Error {}

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" });
export const taipeiDay = (d: Date) => dayFmt.format(d); // YYYY-MM-DD

export function tierFor(qty: number, e: Pick<BookEntry, "priceLt1k" | "price1to10k" | "price11to30k"> | null): { label: string; price: number | null } {
  if (qty <= 999) return { label: "<1Ku", price: e?.priceLt1k ?? null };
  if (qty <= 10000) return { label: "1–10Ku", price: e?.price1to10k ?? null };
  if (qty <= 30000) return { label: "11–30Ku", price: e?.price11to30k ?? null };
  return { label: ">30Ku（沿用 11–30Ku）", price: e?.price11to30k ?? null };
}

export const spoRemaining = (s: Pick<SpoCandidate, "approvedQty" | "usedQty">) => (s.approvedQty === null ? Infinity : s.approvedQty - s.usedQty);

/** SPO 是否適用（不含排序） */
export function spoApplies(s: SpoCandidate, q: { distributorId: string; productId: string; qty: number; date: Date; customerId?: string | null }, extraUsed = 0): boolean {
  if (s.status !== "APPROVED" || s.distributorId !== q.distributorId || s.productId !== q.productId) return false;
  const day = taipeiDay(q.date);
  if (taipeiDay(s.validFrom) > day) return false;
  if (s.validTo && taipeiDay(s.validTo) < day) return false;
  if (s.customerId && s.customerId !== (q.customerId ?? null)) return false; // 客戶專屬 SPO 只給該客戶
  if (!s.customerId && s.customerNameRaw && s.customerNameRaw.trim()) return false; // 指定了客戶但尚未對到客戶主檔 → 先不適用
  if (s.minQty !== null && q.qty < s.minQty) return false;
  if (s.maxQty !== null && q.qty > s.maxQty) return false;
  if (q.qty > spoRemaining(s) - extraUsed) return false;
  return true;
}

/** 純函式：給定候選 SPO 與（已依日期過濾、每本帶該料號 entry 的）Price Book，回傳價格 */
export function resolvePriceFrom(
  q: { distributorId: string; productId: string; qty: number; date: Date; customerId?: string | null },
  spos: SpoCandidate[], books: BookCandidate[], extraUsed: Record<string, number> = {},
): ResolvedPrice {
  if (!Number.isInteger(q.qty) || q.qty <= 0) throw new PriceError("數量必須是正整數");
  const day = taipeiDay(q.date);
  // 版本：生效日 ≤ 當天的最新版（同日以 External 優先）；DRAFT 不用
  const book = books
    .filter((b) => b.status !== "DRAFT" && taipeiDay(b.effectiveDate) <= day)
    .sort((a, b) => b.effectiveDate.getTime() - a.effectiveDate.getTime() || (a.kind === "EXTERNAL" ? -1 : 1) - (b.kind === "EXTERNAL" ? -1 : 1))[0];
  const entry = book?.entry ?? null;
  const tier = tierFor(q.qty, entry);
  const hit = spos
    .filter((s) => spoApplies(s, q, extraUsed[s.id] ?? 0))
    // 指定客戶的 SPO 優先於通用；其次價格較低；再其次較新生效
    .sort((a, b) => Number(!!b.customerId) - Number(!!a.customerId) || a.newCost - b.newCost || b.validFrom.getTime() - a.validFrom.getTime())[0];
  if (hit) return { unitPrice: hit.newCost, source: "SPO", priceBookVersion: book?.name ?? "—", spoId: hit.id, tierLabel: tier.label, endCustomerRef: tier.price };
  if (!book || !entry) throw new PriceError("此料號在當期 Price Book 沒有價格");
  return { unitPrice: entry.distyCost, source: "PB", priceBookVersion: book.name, tierLabel: tier.label, endCustomerRef: tier.price };
}

type Db = PrismaClient | Prisma.TransactionClient;

/** DB 包裝：只讀取同代理商 + 該料號的已核准 SPO，以及生效日 ≤ 當天的 Price Book */
export async function resolvePrice(
  q: { distributorId: string; productId: string; qty: number; date?: Date; customerId?: string | null },
  db: Db = prisma, extraUsed: Record<string, number> = {},
): Promise<ResolvedPrice> {
  const date = q.date ?? new Date();
  const [spos, books] = await Promise.all([
    db.specialPrice.findMany({
      where: { distributorId: q.distributorId, productId: q.productId, status: "APPROVED" },
      select: { id: true, distributorId: true, customerId: true, customerNameRaw: true, productId: true, newCost: true, validFrom: true, validTo: true, status: true, minQty: true, maxQty: true, approvedQty: true, usedQty: true },
    }),
    db.priceBook.findMany({
      where: { status: { not: "DRAFT" }, effectiveDate: { lte: new Date(date.getTime() + 86_400_000) } },
      orderBy: { effectiveDate: "desc" }, take: 6,
      select: { id: true, name: true, kind: true, status: true, effectiveDate: true, entries: { where: { productId: q.productId }, select: { distyCost: true, priceLt1k: true, price1to10k: true, price11to30k: true } } },
    }),
  ]);
  return resolvePriceFrom({ ...q, date }, spos, books.map((b) => ({ id: b.id, name: b.name, kind: b.kind, status: b.status, effectiveDate: b.effectiveDate, entry: b.entries[0] ?? null })), extraUsed);
}

/** 下單日當期版本（含有價料號）：生效日 ≤ 當天的最新版 */
export async function currentBookFor(date: Date, db: Db = prisma) {
  const books = await db.priceBook.findMany({
    where: { status: { not: "DRAFT" }, effectiveDate: { lte: new Date(date.getTime() + 86_400_000) } },
    orderBy: [{ effectiveDate: "desc" }, { kind: "asc" }], take: 6, select: { id: true, name: true, effectiveDate: true },
  });
  const day = taipeiDay(date);
  return books.find((b) => taipeiDay(b.effectiveDate) <= day) ?? null;
}
