/**
 * 報價核價檢查（依報價核對檔 Step1/Step2）：報價單價 vs. 當期 Price Book 級距參考價、vs. 適用 SPO（新 Resale / 新 Cost）。
 * 純函式 compareQuote + DB 包裝 checkQuote。僅內部使用（代理商端不得呼叫）。
 */
import { prisma } from "@/lib/prisma";
import { taipeiDay, tierFor, type BookEntry } from "./resolve";

export type PriceCheckLine = { label: string; ref: number; diff: number; diffPct: number | null };
export type PriceCheck = { bookName: string | null; tierLabel: string; lines: PriceCheckLine[]; verdict: "OK" | "BELOW" | "NO_REF"; verdictText: string };

const r4 = (n: number) => Math.round(n * 10000) / 10000;
export function compareQuote(price: number, qty: number, book: { name: string; entry: BookEntry | null } | null, spo: { newResale: number | null; newCost: number; label: string } | null): PriceCheck {
  const tier = tierFor(qty, book?.entry ?? null);
  const lines: PriceCheckLine[] = [];
  const add = (label: string, ref: number | null | undefined) => { if (ref != null) lines.push({ label, ref, diff: r4(price - ref), diffPct: ref > 0 ? Math.round(((price - ref) / ref) * 10000) / 100 : null }); };
  add(`PB ${tier.label} 參考價`, tier.price);
  add("PB Disty Cost", book?.entry?.distyCost);
  if (spo) { add(`SPO 新 Resale（${spo.label}）`, spo.newResale); add(`SPO 新 Cost（${spo.label}）`, spo.newCost); }
  const primary = spo?.newResale ?? tier.price;
  if (primary == null) return { bookName: book?.name ?? null, tierLabel: tier.label, lines, verdict: "NO_REF", verdictText: "無可比對的參考價（Price Book 無此料號或無級距價）" };
  const below = price < primary - 1e-9;
  return { bookName: book?.name ?? null, tierLabel: tier.label, lines, verdict: below ? "BELOW" : "OK", verdictText: below ? `低於${spo?.newResale != null ? " SPO 新 Resale" : `級距 ${tier.label} 參考價`}，需確認或申請特價` : "符合價目（不低於參考價）" };
}

export async function checkQuote(q: { productId: string; qty: number; price: number; date: Date; customerId: string }): Promise<PriceCheck> {
  const day = taipeiDay(q.date);
  const [books, cust] = await Promise.all([
    prisma.priceBook.findMany({ where: { status: { not: "DRAFT" }, effectiveDate: { lte: new Date(q.date.getTime() + 86_400_000) } }, orderBy: { effectiveDate: "desc" }, take: 6,
      select: { name: true, effectiveDate: true, entries: { where: { productId: q.productId }, select: { distyCost: true, priceLt1k: true, price1to10k: true, price11to30k: true } } } }),
    prisma.customer.findUnique({ where: { id: q.customerId }, select: { distributorId: true } }),
  ]);
  const b = books.find((x) => taipeiDay(x.effectiveDate) <= day && x.entries.length) ?? null;
  let spo = null;
  if (cust?.distributorId) {
    const spos = await prisma.specialPrice.findMany({ where: { distributorId: cust.distributorId, productId: q.productId, status: "APPROVED", OR: [{ customerId: q.customerId }, { customerId: null, customerNameRaw: null }] } /* 指定了客戶但沒對到主檔的 SPO 不當通用價 */, orderBy: [{ validFrom: "desc" }], select: { customerId: true, newCost: true, newResale: true, validFrom: true, validTo: true, projectName: true } });
    const hit = spos.filter((x) => taipeiDay(x.validFrom) <= day && (!x.validTo || taipeiDay(x.validTo) >= day)).sort((a, c) => Number(!!c.customerId) - Number(!!a.customerId))[0];
    if (hit) spo = { newResale: hit.newResale, newCost: hit.newCost, label: hit.customerId ? "客戶專屬" : hit.projectName ?? "通用" };
  }
  return compareQuote(q.price, q.qty, b ? { name: b.name, entry: b.entries[0] ?? null } : null, spo);
}
