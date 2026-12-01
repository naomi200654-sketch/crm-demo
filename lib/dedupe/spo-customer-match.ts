/**
 * SPO 客戶原文 → 客戶主檔 自動配對「建議」（只產生建議，不寫入）＋ 處長確認後的套用。
 * 以（代理商, 客戶原文）為一組，每個名字只需確認一次。比對沿用疑似重複客戶的規則（正規化、SM 對照表、繁簡、拼音、去字尾）。
 * 規則：SPO 的客戶必須是「同一代理商」的客戶主檔（定價時客戶專屬 SPO 只對該代理商的該客戶生效）；
 *       只有別家代理商有相近客戶時，信心最多「低」，並註明代理商不同。
 */
import type { PrismaClient } from "@prisma/client";
import { comparePair, features, loadCustomers, smResolver, type Conf, type Cust } from "./customer-dups";
import { normalizeName } from "@/lib/import/normalize";

type Db = PrismaClient;
const RANK: Record<string, number> = { 高: 3, 中: 2, 低: 1, 無: 0 };
export type MatchConf = Conf | "無";
export type MatchGroup = {
  key: string; distributor: string; text: string; spoIds: string[];
  suggestion: { id: string; name: string; distributor: string | null } | null; conf: MatchConf; reason: string;
  alternatives: string[];
};

const label = (c: Cust) => (c.nameZh && c.nameZh !== c.name ? `${c.name}／${c.nameZh}` : c.name);
export const groupKey = (dist: string, text: string) => `${dist}|${normalizeName(text)}`;

export async function suggestSpoCustomerMatches(db: Db): Promise<MatchGroup[]> {
  const spos = await db.specialPrice.findMany({ where: { customerId: null, customerNameRaw: { not: null }, sourceRef: { startsWith: "spo-master:" } }, select: { id: true, customerNameRaw: true, distributor: { select: { code: true } } }, orderBy: { createdAt: "asc" } });
  const { customers } = await loadCustomers(db);
  const sm = await smResolver(db);
  const feats = customers.map((c) => ({ c, f: features(c, sm) }));
  const groups = new Map<string, MatchGroup>();
  for (const s of spos) {
    const text = s.customerNameRaw!.trim(); if (!text) continue;
    const k = groupKey(s.distributor.code, text);
    const g = groups.get(k) ?? { key: k, distributor: s.distributor.code, text, spoIds: [], suggestion: null, conf: "無" as MatchConf, reason: "", alternatives: [] };
    g.spoIds.push(s.id); groups.set(k, g);
  }
  for (const g of groups.values()) {
    const probe: Cust = { id: "__spo__", name: g.text, nameZh: null, aliases: [], distributorCode: g.distributor, source: "SPO", sourceRef: null, status: "", createdAt: new Date(), opps: 0, pos: 0, possibleDuplicate: false };
    const pf = features(probe, sm);
    const hits: { c: Cust; conf: Conf; reasons: string[]; same: boolean }[] = [];
    for (const { c, f } of feats) {
      const r = comparePair(pf, f); if (!r) continue;
      const same = c.distributorCode === g.distributor;
      hits.push({ c, conf: same ? r.conf : "低", reasons: same ? r.reasons : [...r.reasons, `但此客戶屬於 ${c.distributorCode ?? "直銷"}，不是 ${g.distributor} 的客戶（SPO 只能對同代理商客戶，需先建立或改歸屬）`], same });
    }
    hits.sort((a, b) => RANK[b.conf] - RANK[a.conf] || Number(b.same) - Number(a.same) || (b.c.opps + b.c.pos) - (a.c.opps + a.c.pos));
    const best = hits[0];
    if (best) {
      g.suggestion = { id: best.c.id, name: label(best.c), distributor: best.c.distributorCode };
      g.conf = best.conf;
      const tie = hits.filter((h) => h !== best && h.conf === best.conf && h.same === best.same);
      g.reason = best.reasons.join("；") + (tie.length ? `；另有 ${tie.length} 個同信心候選，請確認` : "");
      if (/[、，,；;]/.test(g.text)) { if (g.conf === "高") g.conf = "中"; g.reason += "；原文含多個客戶名稱，一筆 SPO 只能配一個客戶（已降為中）"; }
      g.alternatives = hits.slice(1, 4).map((h) => `${label(h.c)}［${h.c.id}，${h.c.distributorCode ?? "直銷"}，${h.conf}］`);
    } else {
      const n = customers.filter((c) => c.distributorCode === g.distributor).length;
      g.reason = `客戶主檔中找不到相近名稱（${g.distributor} 共 ${n} 個客戶）；可能需新建客戶`;
    }
  }
  return [...groups.values()].sort((a, b) => a.distributor.localeCompare(b.distributor) || RANK[b.conf] - RANK[a.conf] || a.text.localeCompare(b.text));
}

export type Decision = { distributor: string; text: string; confirm: string; suggestedId: string | null };
/**
 * 處長確認欄：
 *   Y／是／OK／✓ → 採用建議客戶；
 *   填客戶 ID（c 開頭的 cuid）或客戶主檔中「同代理商」的完整名稱 → 改配到該客戶；
 *   N／否／不配 → 不配對（記錄）；空白 → 不處理。
 */
export async function applySpoCustomerDecisions(db: Db, decisions: Decision[], opts: { apply: boolean; actorId: string }) {
  const out: { distributor: string; text: string; result: string; customer?: string; spoRows: number }[] = [];
  const dists = new Map((await db.distributor.findMany({ select: { id: true, code: true } })).map((d) => [d.code, d.id]));
  for (const d of decisions) {
    const v = d.confirm.trim();
    if (!v) continue;
    const distId = dists.get(d.distributor);
    if (!distId) { out.push({ ...d, result: "錯誤：代理商代碼不存在", spoRows: 0 }); continue; }
    const where = { distributorId: distId, customerId: null, sourceRef: { startsWith: "spo-master:" } };
    const all = await db.specialPrice.findMany({ where: { ...where, customerNameRaw: { not: null } }, select: { id: true, customerNameRaw: true } });
    const ids = all.filter((s) => groupKey(d.distributor, s.customerNameRaw!) === groupKey(d.distributor, d.text)).map((s) => s.id);
    if (/^(n|no|否|不配|不配對|x)$/i.test(v)) { out.push({ ...d, result: "不配對（處長確認）", spoRows: ids.length }); continue; }
    let custId: string | null = null;
    if (/^(y|yes|是|ok|v|✓|✔|同意)$/i.test(v)) custId = d.suggestedId;
    else if (/^c[a-z0-9]{20,}$/i.test(v)) custId = v;
    else custId = (await db.customer.findFirst({ where: { distributorId: distId, OR: [{ name: v }, { nameZh: v }] }, select: { id: true } }))?.id ?? null;
    if (!custId) { out.push({ ...d, result: `錯誤：找不到客戶「${v}」（需為同代理商的客戶 ID 或完整名稱）`, spoRows: ids.length }); continue; }
    const cust = await db.customer.findUnique({ where: { id: custId }, select: { id: true, name: true, distributorId: true } });
    if (!cust) { out.push({ ...d, result: `錯誤：客戶 ID ${custId} 不存在`, spoRows: ids.length }); continue; }
    if (cust.distributorId !== distId) { out.push({ ...d, result: `錯誤：客戶「${cust.name}」不屬於 ${d.distributor}，SPO 不能配到別家代理商的客戶`, spoRows: ids.length }); continue; }
    if (!ids.length) { out.push({ ...d, result: "已配對或找不到對應 SPO（略過）", customer: cust.name, spoRows: 0 }); continue; }
    if (opts.apply) {
      await db.$transaction(async (tx) => {
        await tx.specialPrice.updateMany({ where: { id: { in: ids }, customerId: null }, data: { customerId: cust.id } });
        for (const id of ids) await tx.auditLog.create({ data: { userId: opts.actorId, action: "UPDATE", tableName: "SpecialPrice", recordId: id, detail: JSON.stringify({ customerId: cust.id, customer: cust.name, from: d.text, reason: "SPO 客戶配對（處長確認）" }) } });
      });
    }
    out.push({ ...d, result: opts.apply ? "已配對" : "將配對（dry-run）", customer: cust.name, spoRows: ids.length });
  }
  return out;
}
