/**
 * SM 對照表 v22 → Alias（kind: COMPANY / DISTRIBUTOR / CONTACT / PRODUCT / TERM，alias → canonical）。
 * 四個分頁固定版面：客戶與代理商、人名、型號與案號、待確認（pending=true，不視為已核可）。
 * 冪等：unique(kind, normalized, canonical)。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, newReport, short } from "./common";
import { normalizeName } from "./normalize";
import { cellToString, type Workbook } from "./table";

const norm = (s: string) => s.replace(/\s+/g, "").normalize("NFKC");
const DIST_TYPE = /^(distributor|代理商|disti|disty)/i;
const NOISE = /(原文已正確|AI\s*草稿|推測有誤|推測|已正確|同上|無)/;

/** 「狼蛛／狼珠」「A、B；C」→ 別名清單（去括號說明、去雜訊） */
export function splitAliases(raw: string): string[] {
  const t = raw.replace(/[（(][^）)]*[）)]/g, (m) => (NOISE.test(m) ? "" : m));
  return [...new Set(t.split(/[／/、;；,，\n]+/).map((x) => x.trim()).filter((x) => x && !NOISE.test(x) && x.length <= 60))];
}

type Row = { kind: string; alias: string; canonical: string; note: string | null; typeRaw: string | null; confirmSource: string | null; sheet: string; pending: boolean };

export function parseSmWorkbook(wb: Workbook): { rows: Row[]; warnings: string[] } {
  const rows: Row[] = [], warnings: string[] = [];
  for (const sh of wb.sheets) {
    const name = sh.name.trim();
    const spec = name.includes("客戶") ? "company" : name.includes("人名") ? "contact" : name.includes("型號") ? "product" : name.includes("待確認") ? "term" : null;
    if (!spec) { warnings.push(`工作表「${name}」不是 SM 對照表分頁，略過`); continue; }
    for (let i = 1; i < sh.rows.length; i++) {
      const c = (sh.rows[i] ?? []).map((x) => cellToString(x));
      if (!c[0]) continue;
      if (spec === "term") { rows.push({ kind: "TERM", alias: c[0], canonical: c[0], note: c[1] || null, typeRaw: null, confirmSource: null, sheet: name, pending: true }); continue; }
      const canonical = c[0];
      const kind = spec === "contact" ? "CONTACT" : spec === "product" ? "PRODUCT" : DIST_TYPE.test(c[2] ?? "") ? "DISTRIBUTOR" : "COMPANY";
      const typeRaw = spec === "product" ? null : c[2] || null;
      const note = spec === "product" ? c[2] || null : c[3] || null;
      const src = spec === "product" ? c[3] : c[4];
      const aliases = splitAliases(c[1] ?? "");
      if (!aliases.length) aliases.push(canonical); // 沒有別名：正名自成一列，查找時可命中
      for (const a of aliases) rows.push({ kind, alias: a, canonical, note, typeRaw, confirmSource: src || null, sheet: name, pending: false });
    }
  }
  return { rows, warnings };
}

export async function runAlias(db: Db, wb: Workbook, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("alias", ctx);
  const { rows, warnings } = parseSmWorkbook(wb);
  rep.rows = rows.length;
  rep.warnings.push(...warnings);
  const existing = await db.alias.findMany({ select: { id: true, kind: true, normalized: true, canonical: true } });
  const have = new Map(existing.map((e) => [`${e.kind}|${e.normalized}|${e.canonical}`, e.id]));
  const kinds: Record<string, number> = {};
  let n = 0;
  for (const r of rows) {
    n++;
    const normalized = r.kind === "PRODUCT" ? norm(r.alias).toUpperCase() : normalizeName(r.alias) || norm(r.alias);
    const key = `${r.kind}|${normalized}|${r.canonical}`;
    kinds[r.kind + (r.pending ? "(待確認)" : "")] = (kinds[r.kind + (r.pending ? "(待確認)" : "")] ?? 0) + 1;
    const data = { alias: r.alias, note: r.note, typeRaw: r.typeRaw, confirmSource: r.confirmSource, sheet: r.sheet, pending: r.pending };
    if (have.has(key)) {
      if (!ctx.dryRun) await db.alias.update({ where: { id: have.get(key)! }, data });
      addRow(rep, n, "skip", `${r.kind} ${short(r.alias, 24)} → ${short(r.canonical, 24)}（已存在）`);
    } else {
      if (!ctx.dryRun) { const c = await db.alias.create({ data: { kind: r.kind, normalized, canonical: r.canonical, source: "REFERENCE", importBatchId: ctx.batchId ?? null, ...data } }); have.set(key, c.id); }
      else have.set(key, "pending");
      addRow(rep, n, "create", `${r.kind} ${short(r.alias, 24)} → ${short(r.canonical, 24)}`);
    }
  }
  for (const [k, v] of Object.entries(kinds)) rep.extra[k] = v;
  return rep;
}
