/**
 * 疑似重複客戶清單（只產生候選，不合併）。純函式 + 一個讀取 DB 的 buildDupCandidates。
 * 比對：正規化名稱（NFKC、繁→簡、公司字尾、科技／电子等行業字尾、城市／省份前綴）、斜線拆分的
 * 「主名稱／其他名稱」、CustomerAlias、SM 對照表（Alias COMPANY）、中文拼音 ↔ 英文名、包含與 bigram 相似度。
 */
import * as OpenCC from "opencc-js";
import { pinyin } from "pinyin-pro";
import { normalizeName, similarity } from "@/lib/import/normalize";
import { expandKeys, loadAliasIndex, type Db } from "@/lib/import/common";

const t2s = OpenCC.Converter({ from: "tw", to: "cn" });
const hk2s = OpenCC.Converter({ from: "hk", to: "cn" });
export const toSimp = (s: string) => hk2s(t2s(s));

const CN_SUFFIX = /(集团|控股|股份|有限|公司|科技|技术|电子|电器|电声|声学|光电|实业|企业|工业|国际|贸易|智能|智慧|数码|通讯|通信|信息|网络|互联|音响|电脑|制造|精密|事业|厂|部)+$/u;
const GEO = /^(中国|广东省?|广东|深圳市?|东莞市?|广州市?|惠州市?|中山市?|珠海市?|佛山市?|厦门市?|苏州市?|上海市?|北京市?|江苏省?|浙江省?|宁波市?|杭州市?|江西省?|福建省?|安徽省?|马鞍山市?|昆山市?|台湾|台北市?|新北市?|桃园市?|新竹市?|台中市?|香港)/u;
const EN_WORDS = /\b(technology|technologies|tech|electronics?|electric|industrial|industries|industry|international|intl|group|holdings?|trading|digital|acoustics?|audio|microelectronics?|micro|equipment|shenzhen|dongguan|guangdong|guangzhou|xiamen|suzhou|shanghai|beijing|taiwan|taipei|china|hk|hongkong|aiot|smart|intelligent)\b/g;

/** 基本鍵：normalizeName + 繁→簡 */
export const baseKey = (s: string) => normalizeName(toSimp(s));
/** 核心鍵：再去掉英文行業字、中文行業字尾（可重複）與城市前綴 */
export function coreKey(raw: string): { core: string; geoStripped: boolean } {
  let s = toSimp(raw.normalize("NFKC")).toLowerCase();
  s = s.replace(/[(（][^)）]*[)）]/g, " ");
  s = s.replace(EN_WORDS, " ");
  s = normalizeName(s);
  let geo = false;
  for (let i = 0; i < 3; i++) {
    const g = s.replace(GEO, "");
    if (g !== s && g.length >= 2) { s = g; geo = true; }
    const t = s.replace(CN_SUFFIX, "");
    if (t.length >= 2) s = t;
  }
  return { core: s, geoStripped: geo };
}
const isCjk = (s: string) => /[\u3400-\u9fff]/u.test(s);
const isLatin = (s: string) => /^[a-z0-9]+$/.test(s);
export function pinyinKey(s: string): string {
  if (!isCjk(s)) return "";
  return pinyin(s.replace(/[^\u3400-\u9fff]/gu, ""), { toneType: "none", type: "array" }).join("").toLowerCase();
}
/** 斜線、括號拆分：第一段為主名稱，其餘為「其他名稱」（多為品牌或英文名） */
export function splitTokens(name: string): { primary: string; others: string[]; parens: string[] } {
  const parens = [...name.matchAll(/[(（]([^)）]+)[)）]/g)].map((m) => m[1]).filter((x) => !/範例/.test(x));
  const parts = name.replace(/[(（][^)）]*[)）]/g, " ").split(/[\/／、,，+＋|]/).map((x) => x.trim()).filter(Boolean);
  return { primary: parts[0] ?? name, others: parts.slice(1), parens };
}

export type Cust = { id: string; name: string; nameZh: string | null; aliases: string[]; distributorCode: string | null; source: string; sourceRef: string | null; status: string; createdAt: Date; opps: number; pos: number; possibleDuplicate: boolean };
type Feat = { c: Cust; primaries: Set<string>; others: Set<string>; cores: Map<string, boolean>; bases: Set<string>; pinyins: Set<string>; latins: Set<string>; sm: Set<string> };

export function features(c: Cust, sm?: (names: string[]) => string[]): Feat {
  const names = [c.name, c.nameZh, ...c.aliases].filter((x): x is string => !!x && !!x.trim());
  const primaries = new Set<string>(), others = new Set<string>(), bases = new Set<string>(), pinyins = new Set<string>(), latins = new Set<string>();
  const cores = new Map<string, boolean>();
  const addCore = (s: string) => {
    const { core, geoStripped } = coreKey(s);
    if (core.length < 2 || !core.replace(GEO, "") || /^(分|分公司)$/.test(core.replace(GEO, ""))) return ""; // 只剩城市名（如括號裡的「深圳」）不算
    cores.set(core, (cores.get(core) ?? true) && geoStripped);
    return core;
  };
  for (const n of names) {
    const b = baseKey(n); if (b) bases.add(b);
    const { primary, others: o, parens } = splitTokens(n);
    const pc = addCore(primary); if (pc.length >= 2) primaries.add(pc);
    for (const x of [...o, ...parens]) { const k = addCore(x); if (k.length >= 2) others.add(k); }
    if (!o.length && !parens.length) addCore(n);
  }
  for (const k of primaries) { if (isLatin(k)) latins.add(k); else { const p = pinyinKey(k); if (p.length >= 4) pinyins.add(p); } }
  return { c, primaries, others, cores, bases, pinyins, latins, sm: new Set(sm ? sm(names) : []) };
}

export type Conf = "高" | "中" | "低";
const RANK: Record<Conf, number> = { 高: 3, 中: 2, 低: 1 };
export function comparePair(a: Feat, b: Feat): { conf: Conf; reasons: string[] } | null {
  const reasons: string[] = []; let conf: Conf | null = null;
  const up = (c: Conf, r: string) => { reasons.push(r); if (!conf || RANK[c] > RANK[conf]) conf = c; };
  const inter = <T,>(x: Set<T>, y: Set<T>) => [...x].filter((v) => y.has(v));
  const sameBase = inter(a.bases, b.bases);
  if (sameBase.length) up("高", `正規化名稱相同（${sameBase[0]}）`);
  const smHit = [...inter(a.sm, new Set([...b.sm, ...b.bases])), ...inter(b.sm, a.bases)];
  if (smHit.length) up("高", `SM 對照表指向同一家（${smHit[0]}）`);
  const pp = inter(a.primaries, b.primaries);
  if (pp.length) {
    const exactCore = a.cores.get(pp[0]) === false && b.cores.get(pp[0]) === false;
    up(exactCore ? "高" : "中", `主名稱相同（${pp[0]}${exactCore ? "" : "，去除城市前綴後"}）`);
  }
  const po = [...inter(a.primaries, b.others), ...inter(a.others, b.primaries)];
  if (po.length && !pp.length) up("低", `一方主名稱是另一方的品牌／其他名稱（${po[0]}）：多為「ODM／品牌」關係，不一定是同一家`);
  const py = [...[...a.pinyins].filter((p) => b.latins.has(p)), ...[...b.pinyins].filter((p) => a.latins.has(p))];
  if (py.length) up(pp.length ? "高" : "中", `中文拼音與英文名相同（${py[0]}）${pp.length ? "，且主名稱相同" : ""}`);
  // 雙方都有完整且不同的中文法定名稱（如北京朝歌 vs 广东朝歌）→ 可能是關係企業，最多「中」
  const legal = (f: Feat) => (f.c.nameZh && /公司$/.test(f.c.nameZh.trim()) ? baseKey(f.c.nameZh) : null);
  if (conf === "高" && legal(a) && legal(b) && legal(a) !== legal(b)) { conf = "中"; reasons.push("但雙方中文法定名稱不同（可能是關係企業），降為中"); }
  if (!pp.length && !po.length) {
    let best: [string, string, number] | null = null; let kind: "eq" | "in" | "sim" = "sim";
    for (const [x] of a.cores) for (const [y] of b.cores) {
      if (x === y) { best = [x, y, 1]; kind = "eq"; break; }
      const short = x.length <= y.length ? x : y, long = short === x ? y : x;
      const minLen = isLatin(short) ? 4 : 2;
      if (short.length >= minLen && long.includes(short)) { const s = isLatin(short) ? (short.length >= 5 ? 0.9 : 0.7) : short.length >= 3 ? 0.9 : 0.7; if (!best || s > best[2]) { best = [short, long, s]; kind = "in"; } }
      else { const s = similarity(x, y); if (s >= (isLatin(x) && isLatin(y) ? 0.75 : 0.6) && (!best || s > best[2])) { best = [x, y, s]; kind = "sim"; } }
    }
    if (best) {
      if (kind === "eq") up(a.primaries.has(best[0]) && b.primaries.has(best[0]) ? "中" : "低", `核心名稱相同（${best[0]}，去除行業字尾／城市後）`);
      else if (kind === "in") up(best[2] >= 0.9 ? "中" : "低", `名稱包含（「${best[1]}」含「${best[0]}」）`);
      else up(best[2] >= 0.8 ? "中" : "低", `名稱相似（${best[0]} ≈ ${best[1]}，相似度 ${best[2].toFixed(2)}）`);
    }
  }
  const oo = inter(a.others, b.others).filter((x) => !a.primaries.has(x) && !b.primaries.has(x));
  if (oo.length && !conf) up("低", `只共用品牌／其他名稱（${oo.join("、")}），主名稱不同`);
  if (!conf) return null;
  return { conf, reasons };
}

const STATUS_RANK: Record<string, number> = { ACTIVE: 4, REGISTERED: 3, PAUSED: 2, DEVELOPING: 1 };
/** 建議保留：手動／名單匯入優於 DTS 自動建立 → 有商機／POS 多者 → 狀態 → 中英文名都有 → 較早建立 */
export function keeperScore(c: Cust): number[] {
  const auto = c.sourceRef?.startsWith("dts-cust:") ? 0 : 1;
  return [auto, c.opps + c.pos, STATUS_RANK[c.status] ?? 0, c.name && c.nameZh && c.name !== c.nameZh ? 1 : 0, -c.createdAt.getTime()];
}
export function pickKeeper(cs: Cust[]): Cust {
  return [...cs].sort((x, y) => { const a = keeperScore(x), b = keeperScore(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0; })[0];
}

export type PairRow = { group: string; a: Cust; b: Cust; conf: Conf; reasons: string[]; keeper: Cust; groupConf: Conf; groupSize: number };
export function findCandidates(cs: Cust[], sm?: (names: string[]) => string[]): PairRow[] {
  const fs = cs.map((c) => features(c, sm));
  const pairs: { i: number; j: number; conf: Conf; reasons: string[] }[] = [];
  for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
    const r = comparePair(fs[i], fs[j]);
    if (r) pairs.push({ i, j, ...r });
  }
  // 匯入時已標「疑似重複」但上面沒配到的：補上最相近的一筆（低）
  const paired = new Set(pairs.flatMap((p) => [p.i, p.j]));
  for (let i = 0; i < fs.length; i++) {
    if (!cs[i].possibleDuplicate || paired.has(i)) continue;
    let best: [number, number] | null = null;
    for (let j = 0; j < fs.length; j++) if (j !== i) for (const x of fs[i].bases) for (const y of fs[j].bases) { const s = similarity(x, y); if (!best || s > best[1]) best = [j, s]; }
    if (best && best[1] > 0.2) pairs.push({ i: Math.min(i, best[0]), j: Math.max(i, best[0]), conf: "低", reasons: [`匯入時已標疑似重複；最相近為此筆（相似度 ${best[1].toFixed(2)}）`] });
  }
  // 分組：只有「高」以 union-find 串起來；中／低 若兩邊已在同一個高信心群組就併入，否則各自成組
  const parent = cs.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const p of pairs) if (p.conf === "高") parent[find(p.i)] = find(p.j);
  const inHigh = new Set(pairs.filter((p) => p.conf === "高").flatMap((p) => [find(p.i)]));
  const groups = new Map<string, number[]>();
  const keyOf = (p: (typeof pairs)[number]) => (p.conf === "高" || (find(p.i) === find(p.j) && inHigh.has(find(p.i))) ? `G:${find(p.i)}` : `P:${p.i}:${p.j}`);
  for (const p of pairs) { const k = keyOf(p); const g = groups.get(k) ?? []; for (const x of [p.i, p.j]) if (!g.includes(x)) g.push(x); groups.set(k, g); }
  const ordered = [...groups.entries()].map(([k, members]) => {
    const ps = pairs.filter((p) => keyOf(p) === k);
    const gc = ps.reduce<Conf>((m, p) => (RANK[p.conf] > RANK[m] ? p.conf : m), "低");
    return { k, members, ps, gc };
  }).sort((x, y) => RANK[y.gc] - RANK[x.gc] || y.members.length - x.members.length || cs[x.members[0]].name.localeCompare(cs[y.members[0]].name, "zh"));
  const out: PairRow[] = [];
  ordered.forEach((g, n) => {
    const id = `${{ 高: "H", 中: "M", 低: "L" }[g.gc]}${String(n + 1).padStart(3, "0")}`;
    const keeper = pickKeeper(g.members.map((i) => cs[i]));
    for (const p of g.ps.sort((x, y) => RANK[y.conf] - RANK[x.conf])) out.push({ group: id, a: cs[p.i], b: cs[p.j], conf: p.conf, reasons: p.reasons, keeper, groupConf: g.gc, groupSize: g.members.length });
  });
  return out;
}

export async function loadCustomers(db: Db): Promise<{ customers: Cust[]; demoExcluded: number }> {
  const rows = await db.customer.findMany({
    select: { id: true, name: true, nameZh: true, source: true, sourceRef: true, status: true, createdAt: true, possibleDuplicate: true, distributor: { select: { code: true } }, aliases: { select: { alias: true } }, _count: { select: { opportunities: true, posSales: true } } },
    orderBy: { createdAt: "asc" },
  });
  const isDemo = (r: (typeof rows)[number]) => r.source === "DEMO" || /範例/.test(r.name) || /範例/.test(r.nameZh ?? "");
  const customers = rows.filter((r) => !isDemo(r)).map((r) => ({ id: r.id, name: r.name, nameZh: r.nameZh, aliases: r.aliases.map((a) => a.alias), distributorCode: r.distributor?.code ?? null, source: r.source, sourceRef: r.sourceRef, status: r.status, createdAt: r.createdAt, opps: r._count.opportunities, pos: r._count.posSales, possibleDuplicate: r.possibleDuplicate }));
  return { customers, demoExcluded: rows.length - customers.length };
}
export async function smResolver(db: Db) {
  const idx = await loadAliasIndex(db, ["COMPANY"]);
  // 只取「經 SM 表展開出來的額外 key」作為證據，避免自身名稱造成誤判
  return (names: string[]) => { const own = new Set(names.map(normalizeName)); return expandKeys(idx, ["COMPANY"], names).filter((k) => !own.has(k) && k.length >= 2); };
}
