/**
 * 名片／聯絡人匯入（舊 vCard CSV、名片總表 Contact_all 16 欄、CM_NC 45 欄皆可）。
 * - 公司 → Customer（狀態「開發中」、無代理商、owner=admin 待指派）；統編 → Customer.taxId。
 * - 公司屬代理商（名稱、別名或 Email 網域）→ DistributorContact，不建客戶。
 * - Email：個人信箱一律丟棄；公司信箱預設不匯入（includeWorkEmail 才保留）。手機與市話分欄。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, bump, countEmail, expandKeys, loadAliasIndex, makeGetter, newReport, short } from "./common";
import { decideEmail, emailDomain, extractEmail, nameScore, normalizeName } from "./normalize";
import { loadDists, makeDistResolver } from "./distributors";
import { cellToString, type Records } from "./table";

/** Email 網域 → 代理商代碼（僅用來辨識「這個人屬於代理商」，Email 本身仍依規則丟棄） */
const DOMAIN_DIST: Record<string, string> = { "lianxin.example.invalid": "D-LX-TW" }; // 示範站：虛構

/** 以電話國碼推測區域：+86 → CN、+886/0 開頭 → TW、+1 → US、其他 OTHER */
export function regionOfPhone(p: string): "TW" | "CN" | "US" | "OTHER" {
  const t = p.replace(/[\s-]/g, "");
  if (/^\+?886/.test(t) || /^0\d/.test(t)) return "TW";
  if (/^\+?86/.test(t)) return "CN";
  if (/^\+?1\d{10}/.test(t)) return "US";
  return t ? "OTHER" : "TW";
}

export function extractTaxId(text: string): string | null {
  const m = /(?:統一編號|統編|tax\s*id|vat)\s*[:：]?\s*(\d{8})/i.exec(text);
  return m ? m[1] : null;
}

export async function runContacts(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("contacts", ctx, rec.rows.length);
  const g = makeGetter(map);
  const [dists, admin, aliasIdx] = await Promise.all([
    loadDists(db), db.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }), loadAliasIndex(db, ["COMPANY", "DISTRIBUTOR"]),
  ]);
  if (!admin) throw new Error("找不到管理者帳號");
  const dr = makeDistResolver(dists);
  const customers = await db.customer.findMany({ where: { source: { not: "DEMO" } }, select: { id: true, name: true, nameZh: true, aliases: { select: { normalized: true } } } });
  const keyed = customers.map((c) => ({ id: c.id, label: c.nameZh || c.name, keys: [...new Set([...expandKeys(aliasIdx, ["COMPANY"], [c.name, c.nameZh]), ...c.aliases.map((a) => a.normalized)])] }));
  const pendingCompany = new Map<string, string>(); // dry-run：本檔新公司
  const batchId = ctx.batchId ?? null;

  for (const r of rec.rows) {
    const name = g.str(r.cells, "name"), nameEn = g.str(r.cells, "nameEn");
    const company = g.str(r.cells, "company") || g.str(r.cells, "companyEn");
    const display = name || nameEn;
    if (!display) { addRow(rep, r.rowNo, "skip", "沒有姓名"); continue; }
    const warns: string[] = [];
    const rawEmail = g.str(r.cells, "email");
    const domain = emailDomain(extractEmail(rawEmail) ?? "");
    const ed = decideEmail(rawEmail, ctx.includeWorkEmail);
    countEmail(rep, ed);
    const note = g.str(r.cells, "note");
    const taxId = g.str(r.cells, "taxId") || extractTaxId(note) || null;
    const title = g.str(r.cells, "title") || null, dept = g.str(r.cells, "department") || null;
    const mobile = g.str(r.cells, "mobile") || null, phone = g.str(r.cells, "phone") || null, ext = g.str(r.cells, "ext") || null, fax = g.str(r.cells, "fax") || null;
    const address = g.str(r.cells, "address") || g.str(r.cells, "addressEn") || null;
    const website = g.str(r.cells, "website") || null;
    const tag = g.str(r.cells, "tag");
    const extra = Object.entries(rec.headers).map(([i, h]) => ({ i: +i, h })).filter((x) => !(x.i in map) && x.h).map((x) => ({ h: x.h, v: cellToString(r.cells[x.i]) })).filter((x) => x.v);
    const fullNote = [note, tag && `分類：${tag}`, ...extra.map((x) => `${x.h}：${x.v}`)].filter(Boolean).join("；").slice(0, 1500) || null;

    // 是否屬於代理商
    let dist = DOMAIN_DIST[domain] ? dr.byCode.get(DOMAIN_DIST[domain].toLowerCase()) ?? null : null;
    if (!dist && company) {
      const ck = expandKeys(aliasIdx, ["DISTRIBUTOR"], [company]);
      for (const d of dists) {
        const dk = expandKeys(aliasIdx, ["DISTRIBUTOR"], [d.name, d.code]);
        if (dk.some((x) => ck.includes(x)) || dr.resolveText(company)?.id === d.id) { dist = d; break; }
      }
    }
    if (dist) {
      const list = await db.distributorContact.findMany({ where: { distributorId: dist.id }, select: { id: true, name: true } });
      const dup = list.find((c) => c.name === display || (nameEn && c.name.toLowerCase() === nameEn.toLowerCase()));
      if (dup) { addRow(rep, r.rowNo, "skip", `${display} 已是 ${dist.code} 的代理商聯絡人`, warns); continue; }
      if (!ctx.dryRun) await db.distributorContact.create({ data: { distributorId: dist.id, name: display, title, phone: mobile || phone, email: ed.value, source: "IMPORT", importBatchId: batchId, note: [company && `公司：${company}`, nameEn && nameEn !== display && `英文名：${nameEn}`, fullNote].filter(Boolean).join("；") || null } });
      bump(rep, "distributorContacts");
      addRow(rep, r.rowNo, "create", `${display} → 代理商聯絡人（${dist.code} ${dist.name}）`, warns);
      continue;
    }
    if (!company) { addRow(rep, r.rowNo, "error", `${display}：沒有公司，無法掛到客戶`); continue; }
    // 公司 → 客戶（比對既有）
    const ck = expandKeys(aliasIdx, ["COMPANY"], [company]);
    const hit = keyed.find((c) => c.keys.some((x) => ck.includes(x)));
    let customerId: string | null = hit?.id ?? pendingCompany.get(ck[0] ?? "") ?? null;
    if (!hit && !customerId) {
      let best: { label: string; s: number } | null = null;
      for (const c of keyed) for (const x of c.keys) for (const y of ck) { const s = nameScore(x, y); if (s >= 0.8 && (!best || s > best.s)) best = { label: c.label, s }; }
      if (best) { rep.possibleDuplicate++; rep.duplicates.push({ row: r.rowNo, name: company, similarTo: best.label, score: Number(best.s.toFixed(2)) }); warns.push(`公司疑似與「${short(best.label, 30)}」重複`); }
      if (!ctx.dryRun) {
        const c = await db.customer.create({ data: { name: company, nameZh: /[一-鿿]/.test(company) ? company : null, region: regionOfPhone(mobile ?? phone ?? ""), taxId, address, website, ownerId: admin.id, status: "DEVELOPING", source: "IMPORT", sourceRef: `namecard:${normalizeName(company)}`, importBatchId: batchId, possibleDuplicate: !!best, note: "名片匯入：負責業務待指派" } });
        customerId = c.id;
        const n = normalizeName(company);
        if (n) await db.customerAlias.upsert({ where: { customerId_normalized: { customerId: c.id, normalized: n } }, create: { customerId: c.id, alias: company, normalized: n, source: "IMPORT" }, update: {} });
        keyed.push({ id: c.id, label: company, keys: [n] });
      } else { customerId = `pending:${ck[0]}`; pendingCompany.set(ck[0] ?? "", customerId); }
      bump(rep, "customersCreated");
    } else if (hit && !ctx.dryRun && (taxId || address || website)) {
      const cur = await db.customer.findUnique({ where: { id: hit.id }, select: { taxId: true, address: true, website: true } });
      const data: Record<string, string> = {};
      if (taxId && !cur?.taxId) data.taxId = taxId; if (address && !cur?.address) data.address = address; if (website && !cur?.website) data.website = website;
      if (Object.keys(data).length) await db.customer.update({ where: { id: hit.id }, data });
    }
    if (customerId && !customerId.startsWith("pending:")) {
      const list = await db.contact.findMany({ where: { customerId }, select: { id: true, name: true } });
      if (list.some((c) => c.name === display)) { addRow(rep, r.rowNo, "skip", `${display} 已存在於「${short(company, 24)}」`, warns); continue; }
      if (!ctx.dryRun) await db.contact.create({ data: { customerId, name: display, nameEn: nameEn || null, title, department: dept, email: ed.value, phone, mobile, ext, fax, source: "IMPORT", sourceRef: `namecard:${normalizeName(display)}`, importBatchId: batchId } });
    }
    addRow(rep, r.rowNo, "create", `${display} @ ${short(company, 24)}${taxId ? `（統編 ${taxId}）` : ""}`, warns);
  }
  return rep;
}
