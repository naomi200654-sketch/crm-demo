"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { FormModal, Field } from "@/components/ui";
import type { ActionResult } from "@/components/ui";
import { createCustomer, updateCustomer, type CustomerResult } from "@/app/actions/customers";
import { createContact, updateContact, transferCustomer } from "@/app/actions/customers";
import { CUSTOMER_STATUS_LABEL, REGION_LABEL, TIERS } from "@/lib/constants";

type Opt = { id: string; name: string };
export type CustomerDefaults = {
  name?: string; nameZh?: string | null; region?: string; distributorId?: string | null; contact?: string | null;
  tier?: string; status?: string; note?: string | null; ownerId?: string;
};

/** 客戶新增/編輯：自有彈窗，可顯示疑似重複清單並要求勾選確認 */
export function CustomerFormModal({
  id, defaults = {}, distributors, owners, label, className = "btn-primary",
}: {
  id?: string; defaults?: CustomerDefaults; distributors: Opt[]; owners: Opt[] | null; label: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<CustomerResult | null>(null);
  const [pending, start] = useTransition();
  const dups = res && !res.ok && "dups" in res ? res : null;

  function submit(fd: FormData) {
    setRes(null);
    start(async () => {
      try {
        const r = id ? await updateCustomer(id, fd) : await createCustomer(fd);
        if (r.ok) setOpen(false);
        else setRes(r);
      } catch (e) {
        setRes({ ok: false, error: e instanceof Error ? e.message : "發生未知錯誤" });
      }
    });
  }

  return (
    <>
      <button type="button" className={className} onClick={() => { setRes(null); setOpen(true); }}>{label}</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="card w-full max-w-2xl p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-800">{id ? "編輯客戶" : "新增客戶"}</h3>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setOpen(false)} aria-label="關閉"><X size={18} /></button>
            </div>
            <form action={submit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="客戶名稱（英）*"><input name="name" className="input" defaultValue={defaults.name} required maxLength={120} /></Field>
                <Field label="客戶名稱（中）"><input name="nameZh" className="input" defaultValue={defaults.nameZh ?? ""} maxLength={120} /></Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field label="區域 *">
                  <select name="region" className="input" defaultValue={defaults.region ?? "TW"}>
                    {(["TW", "CN"] as const).map((r) => <option key={r} value={r}>{REGION_LABEL[r]}</option>)}
                  </select>
                </Field>
                <Field label="所屬代理商" hint="留空＝直銷；一個客戶只屬一家代理商">
                  <select name="distributorId" className="input" defaultValue={defaults.distributorId ?? ""}>
                    <option value="">（直銷）</option>
                    {distributors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </Field>
                <Field label="等級 *">
                  <select name="tier" className="input" defaultValue={defaults.tier ?? "C"}>{TIERS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="狀態 *">
                  <select name="status" className="input" defaultValue={defaults.status ?? "REGISTERED"}>
                    {Object.entries(CUSTOMER_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                {owners && !id ? (
                  <Field label="負責業務 *">
                    <select name="ownerId" className="input" defaultValue={defaults.ownerId ?? owners[0]?.id} required>
                      {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </Field>
                ) : <div />}
              </div>
              <Field label="聯絡窗口"><input name="contact" className="input" defaultValue={defaults.contact ?? ""} maxLength={200} /></Field>
              <Field label="備註"><textarea name="note" className="input" rows={2} defaultValue={defaults.note ?? ""} maxLength={1000} /></Field>
              {res && !res.ok && (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <p>{res.error}</p>
                  {dups && (
                    <>
                      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
                        {dups.dups.map((m) => (
                          <li key={m.id}>
                            {dups.canLink ? <Link className="underline" href={`/customers/${m.id}`} target="_blank">{m.name}</Link> : m.name}
                            {m.nameZh ? `（${m.nameZh}）` : ""}・{m.distributorName ?? "直銷"}・負責業務：{m.ownerName}{m.exact ? "・名稱完全相同" : ""}
                          </li>
                        ))}
                      </ul>
                      <label className="mt-2 flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="confirmDup" /> 已確認非重複，仍要儲存</label>
                    </>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>取消</button>
                <button type="submit" className="btn-primary" disabled={pending}>{pending ? "處理中…" : "儲存"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export function ContactModal({
  customerId, id, defaults = {}, label, className = "btn-secondary",
}: {
  customerId?: string; id?: string; defaults?: { name?: string; title?: string | null; email?: string | null; phone?: string | null };
  label: string; className?: string;
}) {
  const action = (fd: FormData): Promise<ActionResult> => (id ? updateContact(id, fd) : createContact(customerId!, fd));
  return (
    <FormModal trigger={label} title={id ? "編輯聯絡人" : "新增聯絡人"} action={action} triggerClassName={className}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="姓名 *"><input name="name" className="input" defaultValue={defaults.name} required maxLength={80} /></Field>
        <Field label="職稱"><input name="title" className="input" defaultValue={defaults.title ?? ""} maxLength={80} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email（個資）"><input name="email" type="email" className="input" defaultValue={defaults.email ?? ""} maxLength={120} /></Field>
        <Field label="電話"><input name="phone" className="input" defaultValue={defaults.phone ?? ""} maxLength={40} /></Field>
      </div>
    </FormModal>
  );
}

export function TransferCustomerModal({ id, owners, currentOwnerId }: { id: string; owners: Opt[]; currentOwnerId: string }) {
  return (
    <FormModal trigger="轉移負責業務" title="轉移負責業務" action={(fd) => transferCustomer(id, fd)} submitLabel="轉移">
      <Field label="新負責業務 *" hint="同時轉移此客戶的商機、報價/訂單與未完成拜訪待辦">
        <select name="ownerId" className="input" defaultValue={currentOwnerId} required>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </Field>
    </FormModal>
  );
}
