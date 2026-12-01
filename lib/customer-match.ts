import "server-only";
import { prisma } from "@/lib/prisma";

const SUFFIX = /(股份有限公司|有限公司|股份|公司|co\.?,?\s*ltd\.?|company\s+limited|corporation|corp\.?|incorporated|inc\.?|limited|ltd\.?|llc|gmbh|co\.?)/gi;

/** 正規化名稱：全形轉半形、小寫、移除「（範例）」標記、公司字尾、空白與標點 */
export function normalizeName(raw: string): string {
  let s = raw.normalize("NFKC").toLowerCase();
  s = s.replace(/[(（]\s*範例\s*[)）]/g, "").replace(/範例/g, "");
  s = s.replace(SUFFIX, " ");
  s = s.replace(/[\s\p{P}\p{S}]+/gu, "");
  return s;
}

function bigrams(s: string) {
  const set = new Set<string>();
  if (s.length < 2) { if (s) set.add(s); return set; }
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export type DupMatch = { id: string; name: string; nameZh: string | null; distributorName: string | null; ownerName: string; exact: boolean };

/** 疑似重複比對：跨全處比對（不受權限範圍限制），但只回傳「名稱/代理商/負責業務」最小資訊 */
export async function findDuplicateCustomers(names: (string | null | undefined)[], excludeId?: string): Promise<DupMatch[]> {
  const keys = names.filter((n): n is string => !!n && !!n.trim()).map(normalizeName).filter((k) => k.length >= 2);
  if (!keys.length) return [];
  const all = await prisma.customer.findMany({
    select: { id: true, name: true, nameZh: true, distributor: { select: { name: true } }, owner: { select: { name: true } }, aliases: { select: { normalized: true } } },
  });
  const out: DupMatch[] = [];
  for (const c of all) {
    if (c.id === excludeId) continue;
    const cand = [...[c.name, c.nameZh].filter((x): x is string => !!x).map(normalizeName), ...(c.aliases ?? []).map((a) => a.normalized)].filter(Boolean);
    let best = 0;
    for (const k of keys) for (const x of cand) {
      if (k === x) best = Math.max(best, 1);
      else if (Math.min(k.length, x.length) >= 4 && (k.includes(x) || x.includes(k))) best = Math.max(best, 0.9);
      else best = Math.max(best, similarity(k, x));
    }
    if (best >= 0.8) out.push({ id: c.id, name: c.name, nameZh: c.nameZh, distributorName: c.distributor?.name ?? null, ownerName: c.owner.name, exact: best === 1 });
  }
  return out.slice(0, 8);
}
