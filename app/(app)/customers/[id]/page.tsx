import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canSeeContactEmail, loadContacts } from "@/lib/contact-access";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { canAccessOwned, scope, seesAll } from "@/lib/scope";
import { ActionButton, FormModal } from "@/components/ui";
import { PageHeader, RegionBadge, Tag, Empty } from "@/components/server-ui";
import { CUSTOMER_STATUS_LABEL, CUSTOMER_STATUS_TONE, QUOTE_STATUS_TONE, VISIT_KIND_LABEL, docStatusLabel, DOC_TYPE_LABEL } from "@/lib/constants";
import { calcLineTotal, formatAsp, formatCurrency, formatDate, formatDateTime, formatNumber, parseDateInput, toDateInput } from "@/lib/format";
import { CustomerFormModal, ContactModal, TransferCustomerModal } from "@/components/customers/forms";
import { addCustomerAlias, deleteCustomer, deleteContact, deleteCustomerAlias } from "@/app/actions/customers";

export const dynamic = "force-dynamic";

export default async function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const c = await prisma.customer.findFirst({
    where: { AND: [{ id }, scope.customer(s)] },
    select: {
      id: true, name: true, nameZh: true, region: true, tier: true, status: true, contact: true, note: true, ownerId: true, distributorId: true,
      distributor: { select: { id: true, name: true, ownerId: true } }, owner: { select: { name: true } },
    },
  });
  if (!c) notFound();
  const showEmail = canSeeContactEmail(s, c.ownerId);
  const contacts = await loadContacts(s, c.id); // email 欄位級控制在伺服器端（lib/contact-access.ts）
  await logAudit(s.userId, "VIEW", "Customer", c.id);
  const aliases = await prisma.customerAlias.findMany({ where: { customerId: c.id }, orderBy: { alias: "asc" }, select: { id: true, alias: true } });
  const canEditAlias = s.role !== "DISTRIBUTOR" && canAccessOwned(s, c.ownerId);

  const today = parseDateInput(toDateInput(new Date()))!;
  const [opps, docs, visits, changes, owners, distributors] = await Promise.all([
    prisma.opportunity.findMany({
      where: { AND: [{ customerId: id }, scope.opportunity(s)] }, orderBy: { closeMonth: "asc" },
      select: { id: true, qty: true, price: true, closeMonth: true, product: { select: { model: true } }, stage: { select: { name: true, probability: true, color: true } }, owner: { select: { name: true } } },
    }),
    prisma.quoteOrder.findMany({
      where: { AND: [{ customerId: id }, scope.quoteOrder(s)] }, orderBy: { date: "desc" },
      select: { id: true, number: true, type: true, qty: true, price: true, status: true, date: true, product: { select: { model: true } } },
    }),
    prisma.visit.findMany({
      where: { AND: [{ customerId: id }, scope.visit(s)] }, orderBy: { date: "desc" }, take: 5,
      select: { id: true, date: true, kind: true, summary: true, followUp: true, due: true, done: true },
    }),
    prisma.stageChange.findMany({
      where: { opportunity: { AND: [{ customerId: id }, scope.opportunity(s)] } }, orderBy: { createdAt: "desc" }, take: 20,
      select: { id: true, createdAt: true, reason: true, fromStage: { select: { name: true } }, toStage: { select: { name: true } }, user: { select: { name: true } }, opportunity: { select: { id: true, product: { select: { model: true } } } } },
    }),
    prisma.user.findMany({ where: scope.user(s), select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.distributor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const all = seesAll(s);
  const canReadDist = !!c.distributor && (all || c.distributor.ownerId === s.userId);

  return (
    <div className="space-y-4">
      <PageHeader
        title={c.name}
        subtitle={c.nameZh ?? undefined}
        actions={
          <>
            <CustomerFormModal
              id={c.id} label="編輯" className="btn-secondary" distributors={distributors} owners={null}
              defaults={{ name: c.name, nameZh: c.nameZh, region: c.region, distributorId: c.distributorId, contact: c.contact, tier: c.tier, status: c.status, note: c.note }}
            />
            {all && <TransferCustomerModal id={c.id} owners={owners} currentOwnerId={c.ownerId} />}
            {all && <ActionButton className="btn-danger" confirmText={`確定刪除客戶「${c.name}」？`} action={deleteCustomer.bind(null, c.id)}>刪除</ActionButton>}
            <Link href="/customers" className="btn-ghost">返回列表</Link>
          </>
        }
      />

      <div className="card grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Info label="區域"><RegionBadge region={c.region} /></Info>
        <Info label="等級"><Tag tone={c.tier === "A" ? "red" : c.tier === "B" ? "amber" : "gray"}>{c.tier}</Tag></Info>
        <Info label="狀態"><Tag tone={CUSTOMER_STATUS_TONE[c.status as keyof typeof CUSTOMER_STATUS_TONE] ?? "gray"}>{CUSTOMER_STATUS_LABEL[c.status] ?? c.status}</Tag></Info>
        <Info label="負責業務">{c.owner.name}</Info>
        <Info label="所屬代理商">
          {c.distributor ? (canReadDist ? <Link className="text-brand-700 hover:underline" href={`/distributors/${c.distributor.id}`}>{c.distributor.name}</Link> : c.distributor.name) : "直銷"}
        </Info>
        <Info label="聯絡窗口">{c.contact ?? "—"}</Info>
        <div className="sm:col-span-2"><Info label="備註"><span className="whitespace-pre-wrap">{c.note ?? "—"}</span></Info></div>
      </div>

      <section className="card p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="card-title">客戶別名（重複比對與搜尋皆納入）</h2>
          {canEditAlias && (
            <FormModal trigger="新增別名" title="新增客戶別名" action={addCustomerAlias.bind(null, c.id)} submitLabel="新增">
              <input name="alias" required maxLength={80} className="input" placeholder="例：歐語、A4TECH" />
            </FormModal>
          )}
        </div>
        {aliases.length === 0 ? <p className="text-sm text-slate-500">尚無別名</p> : (
          <div className="flex flex-wrap gap-2">{aliases.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm">{a.alias}
              {canEditAlias && <ActionButton className="text-xs text-red-600 hover:underline" confirmText={`刪除別名「${a.alias}」？`} action={deleteCustomerAlias.bind(null, a.id)}>×</ActionButton>}
            </span>))}</div>
        )}
      </section>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">聯絡人（含個資，僅負責業務／主管／管理者可見）</h2>
          <ContactModal customerId={c.id} label="新增聯絡人" />
        </div>
        {contacts.length === 0 ? <Empty>尚無聯絡人</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">姓名</th><th className="th">職稱</th><th className="th">Email</th><th className="th">電話</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {contacts.map((ct) => (
                <tr key={ct.id}>
                  <td className="td font-medium">{ct.name}</td><td className="td">{ct.title ?? "—"}</td><td className="td">{showEmail ? (ct.email ?? "—") : "（無權限）"}</td><td className="td">{ct.phone ?? "—"}</td>
                  <td className="td text-right">
                    <ContactModal id={ct.id} label="編輯" className="btn-ghost" defaults={ct} />
                    {all && <ActionButton confirmText={`刪除聯絡人「${ct.name}」？`} action={deleteContact.bind(null, ct.id)}>刪除</ActionButton>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">商機</h2>
          <Link href={`/opportunities?customerId=${c.id}`} className="btn-ghost">前往商機頁</Link>
        </div>
        {opps.length === 0 ? <Empty>尚無商機</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">產品</th><th className="th">階段</th><th className="th">預估量</th><th className="th">單價</th><th className="th">預計量產月</th><th className="th">Forecast</th><th className="th">業務</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {opps.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="td"><Link className="font-medium text-brand-700 hover:underline" href={`/opportunities/${o.id}`}>{o.product.model}</Link></td>
                  <td className="td"><span className="badge text-white" style={{ background: o.stage.color }}>{o.stage.name} {o.stage.probability}%</span></td>
                  <td className="td tabular-nums">{formatNumber(o.qty)}</td><td className="td tabular-nums">{formatAsp(o.price)}</td>
                  <td className="td">{o.closeMonth}</td>
                  <td className="td tabular-nums">{formatCurrency(calcLineTotal(o.price, o.qty) * o.stage.probability / 100)}</td>
                  <td className="td">{o.owner.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">報價／訂單</h2></div>
        {docs.length === 0 ? <Empty>尚無報價或訂單</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">單號</th><th className="th">類型</th><th className="th">產品</th><th className="th">數量</th><th className="th">單價</th><th className="th">狀態</th><th className="th">日期</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {docs.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="td"><Link className="font-mono text-brand-700 hover:underline" href={`/quotes/${d.id}`}>{d.number}</Link></td>
                  <td className="td">{DOC_TYPE_LABEL[d.type]}</td><td className="td">{d.product.model}</td>
                  <td className="td tabular-nums">{formatNumber(d.qty)}</td><td className="td tabular-nums">{formatAsp(d.price)}</td>
                  <td className="td"><Tag tone={QUOTE_STATUS_TONE[d.status] ?? "gray"}>{docStatusLabel(d.type, d.status)}</Tag></td>
                  <td className="td">{formatDate(d.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="card-title">最近拜訪／待辦</h2>
          <Link href={`/visits?customerId=${c.id}`} className="btn-ghost">全部拜訪紀錄</Link>
        </div>
        {visits.length === 0 ? <Empty>尚無拜訪紀錄</Empty> : (
          <ul className="divide-y divide-slate-100">
            {visits.map((v) => {
              const overdue = !v.done && !!v.due && v.due < today;
              return (
                <li key={v.id} className={overdue ? "bg-red-50 px-4 py-2.5" : "px-4 py-2.5"}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-slate-500">{formatDate(v.date)}</span><Tag tone="blue">{VISIT_KIND_LABEL[v.kind] ?? v.kind}</Tag>
                    <span className="text-slate-800">{v.summary}</span>
                  </div>
                  {v.followUp && (
                    <div className={overdue ? "mt-1 text-xs font-semibold text-red-700" : "mt-1 text-xs text-slate-500"}>
                      待辦：{v.followUp}・到期 {formatDate(v.due)}・{v.done ? "已完成" : overdue ? "已逾期" : "未完成"}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="card-title">階段異動紀錄</h2></div>
        {changes.length === 0 ? <Empty>尚無階段異動</Empty> : (
          <table className="w-full"><thead className="bg-slate-50"><tr><th className="th">時間</th><th className="th">產品</th><th className="th">異動</th><th className="th">原因</th><th className="th">操作者</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {changes.map((h) => (
                <tr key={h.id}>
                  <td className="td whitespace-nowrap">{formatDateTime(h.createdAt)}</td>
                  <td className="td"><Link className="text-brand-700 hover:underline" href={`/opportunities/${h.opportunity.id}`}>{h.opportunity.product.model}</Link></td>
                  <td className="td">{h.fromStage?.name ?? "（新建）"} → {h.toStage.name}</td>
                  <td className="td text-slate-600">{h.reason ?? "—"}</td><td className="td">{h.user.name}</td>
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
