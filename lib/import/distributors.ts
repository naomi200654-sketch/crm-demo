/** 代理商解析與代理商主檔匯入（依名稱/代碼 upsert） */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, makeGetter, newReport } from "./common";
import { normalizeName, normRegion } from "./normalize";
import { makeUserResolver } from "./common";
import type { Records } from "./table";

export type DistRef = { id: string; code: string; name: string; region: string; ownerId: string | null };
/** 檔名 / 儲存格文字 → 代理商代碼提示（真實代理商慣用名稱） */
export const DIST_HINTS: [RegExp, string][] = [[/宏碩|hongshuo/i, "D-HS-TW"], [/聯鑫|lianxin/i, "D-LX-TW"], [/大統|datong/i, "D-DT-TW"], [/南航|nanhang/i, "D-NH-CN"], [/銳通|ruitong/i, "D-RT-CN"], [/華拓|huatuo/i, "D-HT-CN"]]; // 示範站：虛構代理商提示

export function makeDistResolver(dists: DistRef[]) {
  const byCode = new Map(dists.map((d) => [d.code.toLowerCase(), d]));
  const byNorm = new Map(dists.map((d) => [normalizeName(d.name), d]));
  const resolveText = (raw: string): DistRef | null => {
    const t = raw.trim();
    if (!t) return null;
    const hit = byCode.get(t.toLowerCase()) ?? byNorm.get(normalizeName(t));
    if (hit) return hit;
    for (const [re, code] of DIST_HINTS) if (re.test(t)) return byCode.get(code.toLowerCase()) ?? null;
    return null;
  };
  /** Lianxin 依客戶區域分 TW / CN：區域 TW → D-LX-TW（否則 D-RT-CN）；回傳是否因區域調整 */
  const adjustByRegion = (d: DistRef, region: string | null): { dist: DistRef; adjusted: boolean } => {
    if (d.code === "D-RT-CN" && region === "TW" && byCode.get("d-lx-tw")) return { dist: byCode.get("d-lx-tw")!, adjusted: true };
    return { dist: d, adjusted: false };
  };
  return { resolveText, adjustByRegion, byCode };
}

export async function loadDists(db: Db): Promise<DistRef[]> {
  return db.distributor.findMany({ select: { id: true, code: true, name: true, region: true, ownerId: true } });
}

export async function runDistributors(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("distributors", ctx, rec.rows.length);
  const g = makeGetter(map);
  const users = makeUserResolver(await db.user.findMany({ select: { id: true, name: true, nameZh: true, email: true, erpCode: true, role: true } }));
  const existing = await db.distributor.findMany({ select: { id: true, code: true, name: true } });
  const seen = new Set<string>();
  for (const r of rec.rows) {
    const name = g.str(r.cells, "name"), code = g.str(r.cells, "code");
    if (!name) { addRow(rep, r.rowNo, "error", "缺少代理商名稱"); continue; }
    if (!code) { addRow(rep, r.rowNo, "error", `「${name}」缺少代碼（Distributor.code 必填且唯一）`); continue; }
    if (seen.has(code.toLowerCase())) { addRow(rep, r.rowNo, "skip", `代碼 ${code} 在檔案內重複`); continue; }
    seen.add(code.toLowerCase());
    const region = normRegion(g.str(r.cells, "region") || "").value ?? "TW";
    const ownerRaw = g.str(r.cells, "owner");
    const owner = ownerRaw ? users(ownerRaw) : null;
    const warns: string[] = [];
    if (ownerRaw && !owner) warns.push(`找不到負責業務「${ownerRaw}」，保持空白`);
    const note = g.str(r.cells, "note") || null;
    const ex = existing.find((d) => d.code.toLowerCase() === code.toLowerCase()) ?? existing.find((d) => normalizeName(d.name) === normalizeName(name));
    if (ex) {
      if (!ctx.dryRun) await db.distributor.update({ where: { id: ex.id }, data: { name, region, ...(note ? { note } : {}), ...(owner ? { ownerId: owner.id } : {}) } });
      addRow(rep, r.rowNo, "update", `${ex.code} ${name}`, warns);
    } else {
      if (!ctx.dryRun) {
        const c = await db.distributor.create({ data: { name, code, region, note, ownerId: owner?.id ?? null, ownerConfirmed: false, source: "IMPORT", importBatchId: ctx.batchId ?? null, portalSlug: code } });
        existing.push({ id: c.id, code: c.code, name: c.name });
      }
      addRow(rep, r.rowNo, "create", `${code} ${name}`, warns);
    }
  }
  return rep;
}
