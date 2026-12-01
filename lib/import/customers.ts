/**
 * 客戶名單匯入（含 Microsoft Forms「代理商客戶名單註冊表」）→ Customer + CustomerAlias + Contact + DistributorContact。
 * - 客戶比對：sourceRef → 正規化名稱/別名（含 SM 對照表）精確 → 近似（標記疑似重複，不自動合併）。
 * - 一個客戶只屬一家代理商：精確比對到他家代理商的客戶 → 列為衝突，不建第二筆。
 * - 個人 Email 一律丟棄；公司 Email 僅 includeWorkEmail 才保留。
 * - 冪等：重跑不重複建立；已存在且無變更者計為「略過」。
 */
import type { Db, ImportCtx, ImportReport } from "./common";
import { addRow, bump, countEmail, dateFromFileName, expandKeys, loadAliasIndex, makeGetter, makeUserResolver, newReport, short, ymd } from "./common";
import { decideEmail, nameScore, normalizeName, normRegion, normStatus, normTier } from "./normalize";
import { makeDistResolver, loadDists } from "./distributors";
import { cellToString, type Records } from "./table";

type Known = { id: string; keys: string[]; distributorId: string | null; label: string; sourceRef: string | null; website: string | null };

export async function runCustomers(db: Db, rec: Records, map: Record<number, string>, ctx: ImportCtx): Promise<ImportReport> {
  const rep = newReport("customers", ctx, rec.rows.length);
  const g = makeGetter(map);
  const isForms = g.has("formId") || g.has("filledBy");
  const [dists, userRows, admin, aliasIdx] = await Promise.all([
    loadDists(db),
    db.user.findMany({ select: { id: true, name: true, nameZh: true, email: true, erpCode: true, role: true } }),
    db.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    loadAliasIndex(db, ["COMPANY", "DISTRIBUTOR"]),
  ]);
  if (!admin) throw new Error("找不到管理者帳號");
  const dr = makeDistResolver(dists);
  const findUser = makeUserResolver(userRows);
  const fileDist = (ctx.distributorCode ? dr.byCode.get(ctx.distributorCode.toLowerCase()) : null) ?? dr.resolveText(ctx.fileName);
  const fileDate = dateFromFileName(ctx.fileName);

  const existing = await db.customer.findMany({ where: { source: { not: "DEMO" } }, select: { id: true, name: true, nameZh: true, distributorId: true, sourceRef: true, website: true, aliases: { select: { normalized: true } } } });
  const known: Known[] = existing.map((c) => ({
    id: c.id, distributorId: c.distributorId, label: c.nameZh || c.name, sourceRef: c.sourceRef, website: c.website,
    keys: [...new Set([...expandKeys(aliasIdx, ["COMPANY"], [c.name, c.nameZh]), ...c.aliases.map((a) => a.normalized)])],
  }));
  const batchId = ctx.batchId ?? null;
  const fillers = new Map<string, { distId: string; name: string; email: string | null }>();
  const usedRefs = new Set<string>();

  for (const r of rec.rows) {
    const en = g.str(r.cells, "name"), zh = g.str(r.cells, "nameZh");
    if (!en && !zh) { addRow(rep, r.rowNo, "skip", "沒有客戶名稱"); continue; }
    const label = zh || en;
    const warns: string[] = [];
    // ---- 代理商 ----
    const distRaw = g.str(r.cells, "distributorCode") || g.str(r.cells, "distributor");
    let dist = (distRaw ? dr.resolveText(distRaw) : null) ?? fileDist ?? null;
    if (distRaw && !dr.resolveText(distRaw) && fileDist) warns.push(`代理商「${distRaw}」無法辨識，改用檔名判斷的 ${fileDist.code}`);
    const reg = normRegion(g.str(r.cells, "region"));
    if (!reg.known) warns.push(`區域「${g.str(r.cells, "region")}」無法辨識，設為 OTHER`);
    if (!dist) { addRow(rep, r.rowNo, "error", `「${short(label, 30)}」找不到所屬代理商（請在檔名、欄位或參數指定）`); continue; }
    const adj = dr.adjustByRegion(dist, reg.value);
    if (adj.adjusted) { warns.push(`區域為 TW，改歸 ${adj.dist.code}（檔名預設 ${dist.code}）`); dist = adj.dist; }
    else if (dist.code === "D-RT-CN" && /Lianxin/i.test(ctx.fileName) && reg.value && reg.value !== "CN") warns.push(`Lianxin 名單中區域為 ${reg.value}，維持 ${dist.code}，請確認`);
    const region = reg.value ?? (dist.region === "TW" ? "TW" : "CN");
    // ---- 負責業務 ----
    const ownerRaw = g.str(r.cells, "owner");
    let ownerId = dist.ownerId ?? admin.id;
    if (ownerRaw) {
      const u = findUser(ownerRaw);
      if (u) ownerId = u.id; else warns.push(`找不到負責業務「${ownerRaw}」，改指派給代理商負責業務或管理者`);
    } else if (!dist.ownerId) warns.push("代理商尚無負責業務，暫指派管理者");
    // ---- 識別 ----
    const formId = g.str(r.cells, "formId");
    const ref = formId ? `list:${dist.code}:${formId}` : `import:${dist.code}:${normalizeName(en || zh)}`;
    const keys = expandKeys(aliasIdx, ["COMPANY"], [en, zh]);
    const ownKeys = [en, zh].map(normalizeName).filter(Boolean);
    if (usedRefs.has(ref)) { addRow(rep, r.rowNo, "skip", `${short(label, 30)}：同一檔案內重複列`); continue; }
    usedRefs.add(ref);

    const bySourceRef = known.find((k) => k.sourceRef === ref);
    const exact = bySourceRef ?? known.find((k) => k.keys.some((x) => keys.includes(x)));
    const website = g.str(r.cells, "website") || null;
    const startTime = g.str(r.cells, "startTime"), endTime = g.str(r.cells, "endTime");
    const fillBy = g.str(r.cells, "filledBy");
    const meta = JSON.stringify({ file: ctx.fileName, ...(formId ? { formId } : {}), ...(startTime ? { start: startTime } : {}), ...(endTime ? { done: endTime } : {}), ...(fillBy ? { fillBy } : {}), location: g.str(r.cells, "region") || undefined, row: r.rowNo });

    // 未對應欄位 → 備註
    const extraNotes = Object.entries(rec.headers).map(([i, h]) => ({ i: +i, h })).filter((x) => !(x.i in map) && x.h)
      .map((x) => ({ h: x.h, v: cellToString(r.cells[x.i]) })).filter((x) => x.v);
    const baseNote = [g.str(r.cells, "note"), ...extraNotes.map((x) => `${x.h}：${x.v}`)].filter(Boolean).join("；");

    let customerId: string | null = null;
    let action: "create" | "update" | "skip" = "create";
    if (exact) {
      if (exact.distributorId && exact.distributorId !== dist.id) {
        rep.conflicts.push({ row: r.rowNo, name: label, existing: exact.label, note: "已歸屬其他代理商，未建立第二筆（待業務／主管裁決）" });
        if (!ctx.dryRun) await db.customer.update({ where: { id: exact.id }, data: { possibleDuplicate: true } });
        addRow(rep, r.rowNo, "conflict", `${short(label, 30)} ↔ 已屬其他代理商「${short(exact.label, 30)}」`, warns);
        continue;
      }
      customerId = exact.id;
      const needsWebsite = !!website && !exact.website;
      if (needsWebsite) {
        if (!ctx.dryRun) await db.customer.update({ where: { id: exact.id }, data: { website } });
        exact.website = website; action = "update";
      } else action = "skip";
      addRow(rep, r.rowNo, action, `${short(label, 30)}（${bySourceRef ? "已匯入過" : "同名既有客戶"}）`, warns);
    } else {
      // 近似比對 → 疑似重複（不自動合併）
      let best: { k: Known; s: number } | null = null;
      for (const k of known) {
        let s = 0;
        for (const x of k.keys) for (const y of ownKeys) s = Math.max(s, nameScore(x, y));
        if (s >= 0.75 && (!best || s > best.s)) best = { k, s };
      }
      if (best) { rep.possibleDuplicate++; rep.duplicates.push({ row: r.rowNo, name: label, similarTo: best.k.label, score: Number(best.s.toFixed(2)) }); warns.push(`疑似與「${short(best.k.label, 30)}」重複（相似度 ${best.s.toFixed(2)}）`); }
      const listDate = fileDate ? ymd(fileDate) : "";
      const note = [`由 ${dist.name} 客戶${isForms ? "註冊表" : "名單"}${listDate ? `（${listDate}）` : ""}匯入${fillBy ? `；填表人 ${fillBy}` : ""}。${best ? `疑似與「${best.k.label}」重複，請確認。` : ""}`, baseNote].filter(Boolean).join(" ");
      if (!ctx.dryRun) {
        const c = await db.customer.create({ data: {
          name: en || zh, nameZh: zh || null, region, website, distributorId: dist.id, ownerId,
          contact: g.str(r.cells, "contactName") || null, tier: normTier(g.str(r.cells, "tier")) ?? "C", status: normStatus(g.str(r.cells, "status")) ?? "REGISTERED",
          taxId: g.str(r.cells, "taxId") || null, address: g.str(r.cells, "address") || null,
          source: "IMPORT", sourceRef: ref, importBatchId: batchId, importMeta: meta, possibleDuplicate: !!best, note: note.slice(0, 2000),
        } });
        customerId = c.id;
        for (const a of [en, zh].filter(Boolean)) {
          const n = normalizeName(a);
          if (n) await db.customerAlias.upsert({ where: { customerId_normalized: { customerId: c.id, normalized: n } }, create: { customerId: c.id, alias: a, normalized: n, source: "IMPORT" }, update: {} });
        }
      } else customerId = `pending:${ref}`;
      known.push({ id: customerId!, keys: [...new Set([...keys, ...ownKeys])], distributorId: dist.id, label, sourceRef: ref, website });
      addRow(rep, r.rowNo, "create", `${short(label, 30)} → ${dist.code}／${region}／owner ${userRows.find((u) => u.id === ownerId)?.name ?? "?"}`, warns);
    }

    // ---- 客戶窗口（Contact） ----
    const cw = g.str(r.cells, "contactName");
    const ed = decideEmail(g.str(r.cells, "contactEmail"), ctx.includeWorkEmail);
    countEmail(rep, ed);
    if (cw && customerId) {
      const phone = g.str(r.cells, "contactPhone") || null, mobile = g.str(r.cells, "contactMobile") || null, title = g.str(r.cells, "contactTitle") || null;
      if (customerId.startsWith("pending:")) bump(rep, "contactsCreated");
      else {
        const ex = await db.contact.findFirst({ where: { customerId, name: cw }, select: { id: true, email: true } });
        if (!ex) {
          if (!ctx.dryRun) await db.contact.create({ data: { customerId, name: cw, title, phone, mobile, email: ed.value, source: "IMPORT", sourceRef: ref, importBatchId: batchId } });
          bump(rep, "contactsCreated");
        } else if (ed.value && !ex.email) {
          if (!ctx.dryRun) await db.contact.update({ where: { id: ex.id }, data: { email: ed.value } });
          bump(rep, "contactsUpdated");
        }
      }
    }
    // ---- 代理商側填表人（不是我方 User） ----
    if (fillBy) {
      const key = `${dist.id}:${fillBy.toLowerCase()}`;
      const fe = decideEmail(g.str(r.cells, "filledByEmail"), true).value;
      if (!fillers.has(key)) fillers.set(key, { distId: dist.id, name: /^[a-z]+$/.test(fillBy) ? fillBy.charAt(0).toUpperCase() + fillBy.slice(1) : fillBy, email: fe });
      else if (fe && !fillers.get(key)!.email) fillers.get(key)!.email = fe;
    }
  }
  for (const f of fillers.values()) {
    const list = await db.distributorContact.findMany({ where: { distributorId: f.distId }, select: { id: true, name: true, email: true } });
    const ex = list.find((c) => c.name.toLowerCase() === f.name.toLowerCase());
    if (!ex) {
      if (!ctx.dryRun) await db.distributorContact.create({ data: { distributorId: f.distId, name: f.name, email: f.email, title: "客戶註冊表填表人", source: "IMPORT", importBatchId: batchId, note: "來自代理商客戶名單 Fill By 欄" } });
      bump(rep, "distributorContacts");
    }
  }
  return rep;
}
