import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { isHead, scope, seesAll } from "@/lib/scope";
import { computeInventory } from "@/lib/inventory";
import { ActionButton, FormModal } from "@/components/ui";
import { PageHeader, RegionBadge, Tag, Empty } from "@/components/server-ui";
import { CUSTOMER_STATUS_LABEL, CUSTOMER_STATUS_TONE } from "@/lib/constants";
import { currentYearMonth, formatCurrency, formatDate, formatDateTime, formatNumber, formatPercent, toDateInput } from "@/lib/format";
import { DistContactModal, DistributorFormModal, TransferDistributorModal } from "@/components/distributors/forms";
import { backfillCustomerCodes, confirmDistributorOwner, deleteDistContact, deleteDistributor, updateDistributorProfile } from "@/app/actions/distributors";
import { CreatePartnerUserModal, PartnerUserActions } from "@/components/distributors/PartnerUsers";
import { InternalUploadModal } from "@/components/documents/DocUploadInternal";
import { uploadInternalDocument } from "@/app/actions/documents";
import { internalDocWhere } from "@/lib/documents/service";
import { DOC_TYPES, DOC_TYPE_LABEL, type DocType } from "@/lib/documents/types";

export const dynamic = "force-dynamic";

function lastMonths(n: number): string[] {
  const { year, month } = currentYearMonth();
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const t = year * 12 + (month - 1) - i;
    out.push(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`);
  }
  return out;
}

export default async function DistributorDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const d = await prisma.distributor.findFirst({
    where: { AND: [{ id }, scope.distributor(s)] },
    select: {
      id: true, name: true, code: true, region: true, note: true, isActive: true, ownerConfirmed: true, source: true, erpCustomerCode: true, ownerId: true, owner: { select: { name: true } }, portalSlug: true, brandColor: true, logo: true,
      contractStart: true, contractEnd: true, paymentTerms: true, creditLimit: true, rebateRate: true,
      legalName: true, companyAddress: true, billTo: true, shipTo: true, incoterms: true, customerCodePrefix: true,
      contacts: { select: { id: true, name: true, title: true, email: true, phone: true, isPrimary: true }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] },
    },
  });
  if (!d) notFound();
  await logAudit(s.userId, "VIEW", "Distributor", d.id);

  const all = seesAll(s);
  const months = lastMonths(6);
  const since = new Date(`${months[0]}-01T00:00:00+08:00`);
  const [customers, inv, openings, recentShip, shipRaw, posRaw, owners, partnerUsers, recentPos, docs] = await Promise.all([
    prisma.customer.findMany({
      where: { distributorId: id }, orderBy: { name: "asc" },
      select: { id: true, name: true, nameZh: true, tier: true, status: true, ownerId: true, owner: { select: { name: true } } },
    }),
    computeInventory(id),
    prisma.inventoryOpening.findMany({ where: { distributorId: id }, select: { filledAt: true, filledBy: { select: { name: true } } }, orderBy: { filledAt: "asc" } }),
    prisma.shipment.findMany({ where: { distributorId: id }, orderBy: { shipDate: "desc" }, take: 10, select: { id: true, qty: true, shipDate: true, product: { select: { model: true } } } }),
    prisma.shipment.findMany({ where: { distributorId: id, shipDate: { gte: since } }, select: { qty: true, shipDate: true } }),
    prisma.posSale.findMany({ where: { distributorId: id, saleDate: { gte: since } }, select: { qty: true, saleDate: true } }),
    all ? prisma.user.findMany({ where: scope.user(s), select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    prisma.user.findMany({ where: { role: "DISTRIBUTOR", distributorId: id }, orderBy: { username: "asc" }, select: { id: true, username: true, name: true, email: true, isActive: true, mfaEnabled: true, mustChangePassword: true, lockedUntil: true, partnerRole: true } }),
    prisma.posSale.findMany({ where: { distributorId: id }, orderBy: [{ saleDate: "desc" }, { createdAt: "desc" }], take: 20, select: { id: true, qty: true, saleDate: true, source: true, customer: { select: { name: true } }, product: { select: { model: true } } } }),
    prisma.distributorDocument.findMany({
      where: { AND: [{ distributorId: id }, internalDocWhere(s)] }, orderBy: [{ type: "asc" }, { period: "desc" }, { version: "desc" }],
      select: { id: true, type: true, period: true, periodPending: true, version: true, originalName: true, size: true, visibility: true, uploadedVia: true, createdAt: true, uploadedBy: { select: { name: true } } },
    }),
  ]);

  const canEdit = all || d.ownerId === s.userId;
  const uncoded = await prisma.customer.count({ where: { distributorId: d.id, code: null } });
  const shipBy = new Map<string, number>(), posBy = new Map<string, number>();
  for (const r of shipRaw) { const k = toDateInput(r.shipDate).slice(0, 7); shipBy.set(k, (shipBy.get(k) ?? 0) + r.qty); }
  for (const r of posRaw) { const k = toDateInput(r.saleDate).slice(0, 7); posBy.set(k, (posBy.get(k) ?? 0) + r.qty); }
  const first = openings[0];

  return (
    <div className="space-y-4">
      <PageHeader
        title={d.name}
        subtitle={`代碼 ${d.code}`}
        actions={
          <>
            {all && (
              <DistributorFormModal
                id={d.id} label="編輯" className="btn-secondary" owners={owners}
                defaults={{
                  name: d.name, code: d.code, region: d.region, ownerId: d.ownerId, note: d.note,
                  contractStart: toDateInput(d.contractStart), contractEnd: toDateInput(d.contractEnd), paymentTerms: d.paymentTerms,
                  creditLimit: d.creditLimit, rebatePct: Math.round(d.rebateRate * 10000) / 100, isActive: d.isActive,
                  portalSlug: d.portalSlug, brandColor: d.brandColor, logo: d.logo,
                }}
              />
            )}
            {all && <TransferDistributorModal id={d.id} owners={owners} currentOwnerId={d.ownerId} />}
            {all && <ActionButton className="btn-danger" confirmText={`確定刪除代理商「${d.name}」？`} action={deleteDistributor.bind(null, d.id)}>刪除</ActionButton>}
            <Link href="/distributors" className="btn-ghost">返回列表</Link>
          </>
        }
      />

      {!d.ownerConfirmed && d.source === "REFERENCE" && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="font-semibold">Owner／區域待處長確認</span><span>組織文件之間的負責業務與區域互相矛盾，請以「編輯」修正後確認。來源備註見下方「備註」。</span>
          {isHead(s) && <ActionButton className="btn-secondary" confirmText="確認此代理商的負責業務與區域無誤？" action={confirmDistributorOwner.bind(null, d.id)}>確認無誤</ActionButton>}
        </div>
      )}
      <div className="card grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Info label="區域"><RegionBadge region={d.region} /></Info>
        <Info label="負責業務">{d.owner?.name ?? "未指定"}</Info>
        <Info label="狀態"><Tag tone={d.isActive ? "green" : "gray"}>{d.isActive ? "合作中" : "停用"}</Tag></Info>
        <Info label="名下客戶數">{customers.length}</Info>
        <Info label="合約期間">{d.contractStart || d.contractEnd ? `${formatDate(d.contractStart)} ～ ${formatDate(d.contractEnd)}` : "—"}</Info>
        <Info label="付款條件">{d.paymentTerms ?? "—"}</Info>
        <Info label="信用額度">{formatCurrency(d.creditLimit)}</Info>
        <Info label="折讓率">{formatPercent(d.rebateRate)}</Info>
        <div className="sm:col-span-2 lg:col-span-4"><Info label="備註"><span className="whitespace-pre-wrap">{d.note ?? "—"}</span></Info></div>
      </div>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">推算庫存（截至 {formatDate(new Date(inv.cutoff.getTime() - 1))}）</h2>
          <span className="text-xs text-slate-500">庫存 = 期初 + 原廠出貨累計 − POS 銷售（上個月底）</span>
        </div>
        <p className="px-4 pt-2 text-xs text-slate-500">
          期初庫存：{first ? `${formatDateTime(first.filledAt)} 由 ${first.filledBy.name} 填寫（${openings.length} 個料號）` : "代理商尚未填寫"}
        </p>
        {inv.rows.length === 0 ? <Empty>尚無期初、出貨或 POS 資料</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">產品型號</th><th className="th">系列</th><th className="th text-right">期初</th><th className="th text-right">出貨累計</th><th className="th text-right">POS 累計</th><th className="th text-right">推算庫存</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {inv.rows.map((r) => (
                <tr key={r.productId}>
                  <td className="td font-medium">{r.model}</td><td className="td text-slate-600">{r.family}</td>
                  <td className="td text-right tabular-nums">{formatNumber(r.opening)}</td>
                  <td className="td text-right tabular-nums">{formatNumber(r.shipped)}</td>
                  <td className="td text-right tabular-nums">{formatNumber(r.pos)}</td>
                  <td className={r.stock < 0 ? "td text-right font-semibold tabular-nums text-red-600" : "td text-right font-semibold tabular-nums"}>{formatNumber(r.stock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">近 6 個月出貨／POS（數量）</h2></div>
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">月份</th><th className="th text-right">原廠出貨</th><th className="th text-right">POS 銷售</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {months.map((m) => (
                <tr key={m}><td className="td">{m.replace("-", "/")}</td><td className="td text-right tabular-nums">{formatNumber(shipBy.get(m))}</td><td className="td text-right tabular-nums">{formatNumber(posBy.get(m))}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">最近出貨</h2></div>
          {recentShip.length === 0 ? <Empty>尚無出貨資料</Empty> : (
            <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">出貨日</th><th className="th">產品型號</th><th className="th text-right">數量</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {recentShip.map((r) => <tr key={r.id}><td className="td">{formatDate(r.shipDate)}</td><td className="td">{r.product.model}</td><td className="td text-right tabular-nums">{formatNumber(r.qty)}</td></tr>)}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="card">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">名下客戶（{customers.length}）</h2></div>
        {customers.length === 0 ? <Empty>尚無客戶</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">客戶</th><th className="th">等級</th><th className="th">狀態</th>{all && <th className="th">負責業務</th>}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => {
                const link = all || c.ownerId === s.userId;
                return (
                  <tr key={c.id}>
                    <td className="td">
                      {link ? <Link className="font-medium text-brand-700 hover:underline" href={`/customers/${c.id}`}>{c.name}</Link> : <span className="font-medium">{c.name}</span>}
                      {c.nameZh && <span className="ml-2 text-xs text-slate-500">{c.nameZh}</span>}
                    </td>
                    <td className="td"><Tag tone={c.tier === "A" ? "red" : c.tier === "B" ? "amber" : "gray"}>{c.tier}</Tag></td>
                    <td className="td"><Tag tone={CUSTOMER_STATUS_TONE[c.status as keyof typeof CUSTOMER_STATUS_TONE] ?? "gray"}>{CUSTOMER_STATUS_LABEL[c.status] ?? c.status}</Tag></td>
                    {all && <td className="td">{c.owner.name}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">最近 POS 明細（20 筆）</h2></div>
        {recentPos.length === 0 ? <Empty>尚無 POS 資料</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">銷售日期</th><th className="th">客戶</th><th className="th">產品型號</th><th className="th text-right">數量</th><th className="th">來源</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {recentPos.map((r) => <tr key={r.id}><td className="td">{formatDate(r.saleDate)}</td><td className="td">{r.customer?.name ?? "—"}</td><td className="td">{r.product.model}</td><td className="td text-right tabular-nums">{formatNumber(r.qty)}</td><td className="td text-xs text-slate-500">{r.source}</td></tr>)}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">文件／報告專區（{docs.length}）</h2>
          <InternalUploadModal action={uploadInternalDocument.bind(null, d.id)} types={DOC_TYPES.map((t) => [t, DOC_TYPE_LABEL[t]] as [string, string])} />
        </div>
        {docs.length === 0 ? <Empty>尚無文件</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">類型</th><th className="th">期間</th><th className="th">版本</th><th className="th">檔名</th><th className="th">可見性</th><th className="th">來源</th><th className="th">上傳</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {docs.map((x) => (
                <tr key={x.id}>
                  <td className="td">{DOC_TYPE_LABEL[x.type as DocType] ?? x.type}</td>
                  <td className="td">{x.period ?? "—"}{x.periodPending && <span className="ml-1"><Tag tone="amber">待確認</Tag></span>}</td>
                  <td className="td">v{x.version}</td>
                  <td className="td"><a className="font-medium text-brand-700 hover:underline" href={`/documents/${x.id}/download`}>{x.originalName}</a></td>
                  <td className="td">{x.visibility === "INTERNAL_ONLY" ? <Tag tone="red">僅內部</Tag> : <Tag tone="green">代理商可見</Tag>}</td>
                  <td className="td text-xs">{x.uploadedVia}</td>
                  <td className="td text-xs">{x.uploadedBy.name}<div className="text-slate-400">{formatDateTime(x.createdAt)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" data-testid="dist-profile">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div><h2 className="card-title">訂單基本資料與客戶代碼</h2>
            <p className="text-xs text-slate-500">設定一次即可；代理商下單時自動帶入並印在「{d.legalName || d.name} Purchase Order」上，代理商無法修改。</p></div>
          {canEdit && <div className="flex flex-wrap gap-2">
            <FormModal trigger="編輯基本資料" title="訂單基本資料與客戶代碼前綴" wide action={updateDistributorProfile.bind(null, d.id)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><label className="label">公司全名（訂單抬頭）</label><input name="legalName" defaultValue={d.legalName ?? ""} maxLength={200} className="input" placeholder={d.name} /></div>
                <div className="sm:col-span-2"><label className="label">公司地址</label><input name="companyAddress" defaultValue={d.companyAddress ?? ""} maxLength={500} className="input" /></div>
                <div><label className="label">Bill to（帳單／發票地址）</label><textarea name="billTo" defaultValue={d.billTo ?? ""} maxLength={500} rows={3} className="input" /></div>
                <div><label className="label">Ship to（出貨地址）</label><textarea name="shipTo" defaultValue={d.shipTo ?? ""} maxLength={500} rows={3} className="input" /></div>
                <div><label className="label">付款條件</label><input name="paymentTerms" list="pt-opts" defaultValue={d.paymentTerms ?? ""} maxLength={120} className="input" />
                  <datalist id="pt-opts"><option value="T/T in advance" /><option value="T/T 30 days" /><option value="T/T 45 days" /><option value="T/T 60 days" /><option value="O/A 30 days" /></datalist></div>
                <div><label className="label">交易條件（Incoterms）</label><select name="incoterms" defaultValue={d.incoterms ?? ""} className="input">
                  <option value="">（未設定）</option>{["FOB Taiwan", "FOB Hong Kong", "EXW Taiwan", "CIF", "CIP", "DAP", "DDP"].map((x) => <option key={x} value={x}>{x}</option>)}
                  {d.incoterms && !["FOB Taiwan", "FOB Hong Kong", "EXW Taiwan", "CIF", "CIP", "DAP", "DDP"].includes(d.incoterms) && <option value={d.incoterms}>{d.incoterms}</option>}</select></div>
                <div><label className="label">客戶代碼前綴（1 個英文字母）</label><input name="customerCodePrefix" defaultValue={d.customerCodePrefix ?? ""} maxLength={1} pattern="[A-Za-z]" className="input uppercase" placeholder="例：O" />
                  <p className="mt-1 text-xs text-slate-500">新客戶自動編為「前綴＋3 碼」（例 O001）。已有代碼的客戶不會改號（轉到別家代理商也保留原代碼）。</p></div>
              </div>
            </FormModal>
            {d.customerCodePrefix && <ActionButton className="btn-secondary" action={backfillCustomerCodes.bind(null, d.id)}>補編客戶代碼{uncoded > 0 ? `（${uncoded} 個未編）` : ""}</ActionButton>}
          </div>}
        </div>
        <dl className="grid gap-x-6 gap-y-2 p-4 text-sm sm:grid-cols-2">
          {([["公司全名", d.legalName], ["公司地址", d.companyAddress], ["Bill to", d.billTo], ["Ship to", d.shipTo], ["付款條件", d.paymentTerms], ["交易條件", d.incoterms], ["客戶代碼前綴", d.customerCodePrefix ? `${d.customerCodePrefix}（例 ${d.customerCodePrefix}001；尚未編碼 ${uncoded} 個）` : null]] as const).map(([k, v]) => (
            <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="whitespace-pre-line">{v || <span className="text-amber-700">未設定</span>}</dd></div>
          ))}
        </dl>
      </section>

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div><h2 className="card-title">代理商入口帳號</h2>
            <p className="text-xs text-slate-500">入口網址：<span className="font-mono">/partner/{d.portalSlug ?? "（尚未設定入口代碼）"}/login</span>・代理商帳號一律強制 MFA・首次登入強制改密碼・每家最多 5 個啟用帳號（{partnerUsers.filter((u) => u.isActive).length}/5）</p></div>
          {canEdit && d.portalSlug && <CreatePartnerUserModal distributorId={d.id} />}
        </div>
        {partnerUsers.length === 0 ? <Empty>尚無入口帳號</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">帳號</th><th className="th">姓名</th><th className="th">Email</th><th className="th">角色</th><th className="th">狀態</th><th className="th">MFA</th>{canEdit && <th className="th" />}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {partnerUsers.map((u) => (
                <tr key={u.id}>
                  <td className="td font-mono text-xs">{u.username}</td><td className="td">{u.name}</td><td className="td">{u.email}</td>
                  <td className="td text-xs">{u.partnerRole === "APPROVER" ? "主管（可核准）" : "下單人員"}</td>
                  <td className="td">
                    <div className="flex flex-wrap items-center gap-1">
                      {u.isActive ? (u.lockedUntil && u.lockedUntil > new Date() ? <Tag tone="red">鎖定中</Tag> : <Tag tone="green">啟用</Tag>) : <Tag tone="gray">停用</Tag>}
                      {u.mustChangePassword && <Tag tone="amber">需改密碼</Tag>}
                    </div>
                  </td>
                  <td className="td">{u.mfaEnabled ? <Tag tone="green">已綁定</Tag> : <Tag tone="amber">未綁定（首次登入綁定）</Tag>}</td>
                  {canEdit && <td className="td whitespace-nowrap text-right"><PartnerUserActions userId={u.id} name={u.name} isActive={u.isActive} mfaEnabled={u.mfaEnabled} partnerRole={u.partnerRole} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">代理商聯絡人</h2>
          {canEdit && <DistContactModal distributorId={d.id} label="新增聯絡人" />}
        </div>
        {d.contacts.length === 0 ? <Empty>尚無聯絡人</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">姓名</th><th className="th">職稱</th><th className="th">Email</th><th className="th">電話</th>{canEdit && <th className="th" />}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {d.contacts.map((c) => (
                <tr key={c.id}>
                  <td className="td font-medium">{c.name}{c.isPrimary && <span className="ml-2"><Tag tone="blue">主要</Tag></span>}</td>
                  <td className="td">{c.title ?? "—"}</td><td className="td">{c.email ?? "—"}</td><td className="td">{c.phone ?? "—"}</td>
                  {canEdit && (
                    <td className="td text-right">
                      <DistContactModal id={c.id} label="編輯" className="btn-ghost" defaults={c} />
                      {all && <ActionButton confirmText={`刪除聯絡人「${c.name}」？`} action={deleteDistContact.bind(null, c.id)}>刪除</ActionButton>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-0.5 text-sm text-slate-800">{children}</div>
    </div>
  );
}
