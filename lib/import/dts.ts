/**
 * DTS（Design Tracking）匯入 → Opportunity。支援 Nanhang（DTS_Nanhang_261105）與 Lianxin（DTS_Lianxin_20261011）雙列表頭版面。
 * - 狀態：NBO / Pending / DI / DW / MP 與 1.NBO / 2.Design-ln / 3.Design-Win（含原文拼字）→ StageAlias → 階段；原文存 dtsStatusRaw。
 * - Priority 'Middile' 拼字 → MIDDLE；Confidence 文字（High/Middle/Low）或 0–1 數字。
 * - ASP × Volume(K/月) → qty（年量＝月量×12）、price；月潛在營收 = qty×price/12。
 * - Sales 欄是代理商側業務（不是我方 User）；我方 owner = 代理商 Owner。
 * - 冪等鍵：代理商 + 客戶 + P/N + 應用（存於 sourceRef）。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, dateFromFileName, expandKeys, loadAliasIndex, makeGetter, newReport, parseDateLoose, short, toTaipeiMidnight, toUsd, twdFields } from "./common";
import { nameScore, normalizeName, normRegion } from "./normalize";
import { loadDists, makeDistResolver } from "./distributors";
import type { Records } from "./table";

export type StageToken = "NBO" | "PENDING" | "DI" | "DW" | "MP";
export function normStageToken(raw: string): StageToken | null {
  const t = raw.normalize("NFKC").toLowerCase().replace(/^[\s\d.、)）-]+/, "").trim();
  if (!t) return null;
  if (/nbo|new\s*business/.test(t)) return "NBO";
  if (/pend|待/.test(t)) return "PENDING";
  if (/design[\s-]*win|^dw$|中標/.test(t)) return "DW";
  if (/design[\s-]*(in|ln|1n)|^di$|導入/.test(t)) return "DI";
  if (/^mp$|mass|量產/.test(t)) return "MP";
  return null;
}
export function normPriority(raw: string): "HIGH" | "MIDDLE" | "LOW" | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  if (/^h|高/.test(t)) return "HIGH";
  if (/^m|中/.test(t)) return "MIDDLE"; // 含 Middile 拼字
  if (/^l|低/.test(t)) return "LOW";
  return null;
}
export function normConfidence(raw: unknown): { value: number | null; raw: string } {
  if (raw === null || raw === undefined || raw === "") return { value: null, raw: "" };
  if (typeof raw === "number") return { value: raw > 1 ? Math.min(raw / 100, 1) : raw, raw: String(raw) };
  const t = String(raw).trim(), l = t.toLowerCase();
  if (/^[\d.]+$/.test(t)) { const n = Number(t); return { value: n > 1 ? Math.min(n / 100, 1) : n, raw: t }; }
  if (/^h|高/.test(l)) return { value: 0.8, raw: t };
  if (/^m|中/.test(l)) return { value: 0.5, raw: t };
  if (/^l|低/.test(l)) return { value: 0.2, raw: t };
  return { value: null, raw: t };
}
/** 「9.17 …」「2026-9-20：…」開頭的更新日 */
export function leadingDate(text: string, fallbackYear: number): Date | null {
  const a = /^\s*(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(text);
  if (a) return new Date(Date.UTC(+a[1], +a[2] - 1, +a[3]));
  const b = /^\s*(\d{1,2})[./](\d{1,2})(?!\d)/.exec(text);
  if (b && +b[1] >= 1 && +b[1] <= 12 && +b[2] >= 1 && +b[2] <= 31) return new Date(Date.UTC(fallbackYear, +b[1] - 1, +b[2]));
  return null;
}
const ymKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export async function runDts(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("dts", ctx, rec.rows.length);
  const g = makeGetter(map);
  const tw = twdFields(rec.headers, map, ctx);
  const [dists, prods, aliasIdx, stageAliases, admin, customers, stages] = await Promise.all([
    loadDists(db), db.product.findMany({ select: { id: true, model: true } }), loadAliasIndex(db, ["COMPANY"]),
    db.stageAlias.findMany({ select: { alias: true, stageId: true, label: true } }),
    db.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    db.customer.findMany({ where: { source: { not: "DEMO" } }, select: { id: true, name: true, nameZh: true, distributorId: true, aliases: { select: { normalized: true } } } }),
    db.pipelineStage.findMany({ select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  if (!admin) throw new Error("找不到管理者帳號");
  if (!stageAliases.length) rep.warnings.push("尚無 StageAlias 對照（請先執行 npm run seed:stage-alias）；狀態一律對到第一階段");
  const dr = makeDistResolver(dists);
  const fileDist = (ctx.distributorCode ? dr.byCode.get(ctx.distributorCode.toLowerCase()) : null) ?? dr.resolveText(ctx.fileName);
  const fileDate = dateFromFileName(ctx.fileName) ?? new Date();
  const models = prods.map((p) => p.model).sort((a, b) => b.length - a.length);
  const modelRe = models.length ? new RegExp(`(?<![A-Za-z0-9])(${models.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![A-Za-z0-9])`, "gi") : null;
  const pidOf = new Map(prods.map((p) => [p.model.toUpperCase(), p.id]));
  const ck = customers.map((c) => ({ c, keys: [...new Set([...expandKeys(aliasIdx, ["COMPANY"], [c.name, c.nameZh]), ...c.aliases.map((a) => a.normalized)])] }));
  const existingOpps = await db.opportunity.findMany({ where: { sourceRef: { startsWith: "dts:" } }, select: { id: true, sourceRef: true, stageId: true, qty: true, price: true, latestProgress: true, distributorId: true } });
  const seen = new Set<string>();
  const pendingCust = new Map<string, string>();
  for (const r of rec.rows) {
    const customerRaw = g.str(r.cells, "customer");
    if (!customerRaw && !g.str(r.cells, "pn")) continue;
    const warns: string[] = [];
    const distRaw = g.str(r.cells, "distributor");
    let dist = (distRaw ? dr.resolveText(distRaw) : null) ?? fileDist;
    if (!dist) { addRow(rep, r.rowNo, "error", "找不到代理商（Disti 欄或檔名）"); continue; }
    if (dist.code === "D-RT-CN" && /Lianxin/i.test(distRaw) && /\btw\b|台灣/i.test(ctx.fileName)) dist = dr.byCode.get("d-lx-tw") ?? dist;
    const pnText = g.str(r.cells, "pn");
    const found = [...new Set([...(pnText.matchAll(modelRe ?? /$^/g))].map((m) => m[1].toUpperCase()))];
    if (!found.length) { addRow(rep, r.rowNo, "error", `原廠 Part#「${short(pnText, 24) || "空白"}」不在產品主檔`); continue; }
    if (found.length > 1) warns.push(`組合料號 ${found.join("+")}：只以 ${found[0]} 建立一筆，其餘寫入專案名稱`);
    const model = found[0];
    const app = g.str(r.cells, "application");
    const token = normStageToken(g.str(r.cells, "status"));
    const sa = token ? stageAliases.find((s) => s.alias === token) : null;
    if (!token) warns.push(`狀態「${g.str(r.cells, "status")}」無法辨識，暫以第一階段（${stages[0]?.name}）`);
    const stageId = sa?.stageId ?? stages[0]?.id;
    if (!stageId) { addRow(rep, r.rowNo, "error", "系統沒有任何階段"); continue; }
    const initial = parseDateLoose(g.raw(r.cells, "initialDate"));
    const asp = toUsd(g.num(r.cells, "asp"), "asp", tw, ctx.fx);
    const vol = g.num(r.cells, "volume");
    const rev = g.num(r.cells, "revenue");
    if (asp !== null && vol !== null && rev !== null && Math.abs(asp * vol - rev) > Math.max(0.5, rev * 0.02)) warns.push(`ASP×Volume=${(asp * vol).toFixed(2)} 與 Revenue ${rev} 不一致`);
    const qty = vol !== null ? Math.round(vol * 1000 * 12) : 0;
    const price = asp ?? 0;
    const prio = normPriority(g.str(r.cells, "priority"));
    const conf = normConfidence(g.raw(r.cells, "confidence"));
    const dev: Record<string, string> = {};
    for (const k of ["evt", "dvt", "pvt", "mp"] as const) { const raw = g.raw(r.cells, k); const d = parseDateLoose(raw); const v = d ? d.toISOString().slice(0, 10) : g.str(r.cells, k); if (v) dev[k.toUpperCase()] = v; }
    const progress = g.text(r.cells, "statusUpdate");
    const updated = leadingDate(progress, fileDate.getUTCFullYear()) ?? fileDate;
    const mpDate = parseDateLoose(g.raw(r.cells, "mp"));
    const closeMonth = ymKey(mpDate ?? fileDate);
    const level = g.str(r.cells, "level").toUpperCase().match(/^[ABC]/)?.[0] ?? null;
    // 客戶：本代理商 → 全部；找不到則（apply 時）建立
    const keys = expandKeys(aliasIdx, ["COMPANY"], [customerRaw]);
    const own = ck.find((x) => x.c.distributorId === dist!.id && x.keys.some((k) => keys.includes(k)));
    const any = own ?? ck.find((x) => x.keys.some((k) => keys.includes(k)));
    let customerId = any?.c.id ?? pendingCust.get(keys[0] ?? "") ?? null;
    if (any && any.c.distributorId && any.c.distributorId !== dist.id) warns.push(`客戶已歸屬其他代理商，商機仍掛 ${dist.code}，請業務確認`);
    if (!any && !customerId) {
      const near = ck.map((x) => ({ x, s: Math.max(0, ...x.keys.flatMap((a) => keys.map((b) => nameScore(a, b)))) })).sort((a, b) => b.s - a.s)[0];
      warns.push(`客戶「${short(customerRaw, 20)}」不在客戶主檔，將新建（狀態：開發中）${near && near.s >= 0.75 ? `；疑似與「${near.x.c.nameZh || near.x.c.name}」重複` : ""}`);
      if (!ctx.dryRun) {
        const c = await db.customer.create({ data: { name: customerRaw, nameZh: /[一-鿿]/.test(customerRaw) ? customerRaw : null, region: dist.region === "TW" ? "TW" : normRegion("CN").value ?? "CN", distributorId: dist.id, ownerId: dist.ownerId ?? admin.id, status: "DEVELOPING", source: "IMPORT", sourceRef: `dts-cust:${dist.code}:${normalizeName(customerRaw)}`, importBatchId: ctx.batchId ?? null, website: g.str(r.cells, "website") || null, possibleDuplicate: !!(near && near.s >= 0.75), note: `由 DTS（${ctx.fileName}）匯入` } });
        customerId = c.id;
        const n = normalizeName(customerRaw);
        await db.customerAlias.upsert({ where: { customerId_normalized: { customerId: c.id, normalized: n } }, create: { customerId: c.id, alias: customerRaw, normalized: n, source: "IMPORT" }, update: {} });
        ck.push({ c: { id: c.id, name: c.name, nameZh: c.nameZh, distributorId: dist.id, aliases: [] }, keys: [n] });
      } else { customerId = `pending:${keys[0]}`; pendingCust.set(keys[0] ?? "", customerId); }
    }
    const ref = `dts:${dist.code}:${normalizeName(customerRaw)}|${model}|${normalizeName(app)}`;
    if (seen.has(ref)) { addRow(rep, r.rowNo, "skip", `${short(customerRaw, 16)} ${model}／${app}：檔案內重複（客戶+P/N+應用）`, warns); continue; }
    seen.add(ref);
    const ex = existingOpps.find((o) => o.sourceRef === ref && o.distributorId === dist!.id);
    const data = {
      customerId: customerId!, productId: pidOf.get(model)!, application: app || null, stageId, qty, price, closeMonth, ownerId: dist.ownerId ?? admin.id,
      nextStep: progress ? progress.split("\n")[0].slice(0, 200) : null, latestProgress: progress ? progress.slice(0, 4000) : null, lastUpdatedAt: updated,
      distributorId: dist.id, brand: g.str(r.cells, "brand") || null,
      projectName: [g.str(r.cells, "projectName") || g.str(r.cells, "modelNo"), found.length > 1 ? `組合料號 ${found.join("+")}` : ""].filter(Boolean).join("；").slice(0, 300) || null,
      dtsLevel: level, priority: prio, confidence: conf.value, confidenceRaw: conf.raw || null, devPhase: Object.keys(dev).length ? JSON.stringify(dev) : null,
      dtsStatusRaw: g.str(r.cells, "status") || null, source: "IMPORT", sourceRef: ref, importBatchId: ctx.batchId ?? null,
    };
    const label = `${short(customerRaw, 16)}／${model}／${app || "—"}／${sa?.label ?? token ?? "?"}／月營收 ${((qty * price) / 12 / 1000).toFixed(1)}K`;
    if (ex) {
      const same = ex.stageId === stageId && ex.qty === qty && ex.price === price && (ex.latestProgress ?? null) === data.latestProgress;
      if (!same && !ctx.dryRun) {
        await db.opportunity.update({ where: { id: ex.id }, data: { ...data, customerId: undefined, ownerId: undefined, importBatchId: undefined } });
        if (ex.stageId !== stageId) await db.stageChange.create({ data: { opportunityId: ex.id, fromStageId: ex.stageId, toStageId: stageId, userId: ctx.actorId, reason: "DTS 匯入更新" } });
      }
      addRow(rep, r.rowNo, same ? "skip" : "update", label, warns);
    } else {
      if (!ctx.dryRun && !String(customerId).startsWith("pending:")) {
        const o = await db.opportunity.create({ data });
        await db.stageChange.create({ data: { opportunityId: o.id, fromStageId: null, toStageId: stageId, userId: ctx.actorId, reason: "DTS 匯入建立" } });
        existingOpps.push({ id: o.id, sourceRef: ref, stageId, qty, price, latestProgress: data.latestProgress, distributorId: dist.id });
      }
      addRow(rep, r.rowNo, "create", label, warns);
    }
  }
  return rep;
}
