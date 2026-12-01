"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { ActionButton, Field, FormModal } from "@/components/ui";
import { saveVisit, toggleVisitDone, deleteVisit } from "@/app/actions/visits";
import { VISIT_KIND_LABEL } from "@/lib/constants";

export type VisitDefaults = {
  id?: string; customerId?: string; date?: string; kind?: string; summary?: string; decision?: string | null;
  followUp?: string | null; due?: string; done?: boolean; ownerId?: string;
};
type Opt = { value: string; label: string };

function Fields({ d, customers, owners }: { d: VisitDefaults; customers: Opt[]; owners: Opt[] | null }) {
  return (
    <>
      {d.id && <input type="hidden" name="id" value={d.id} />}
      <div className="grid grid-cols-2 gap-3">
        <Field label="客戶 *">
          <select name="customerId" className="input" defaultValue={d.customerId ?? ""} required>
            <option value="" disabled>請選擇客戶</option>
            {customers.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="日期 *"><input name="date" type="date" className="input" defaultValue={d.date} required /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="方式 *">
          <select name="kind" className="input" defaultValue={d.kind ?? "VISIT"}>
            {Object.entries(VISIT_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        {owners && (
          <Field label="負責業務" hint="未選則為客戶負責業務">
            <select name="ownerId" className="input" defaultValue={d.ownerId ?? ""}>
              <option value="">（客戶負責業務）</option>
              {owners.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label="內容摘要 *"><textarea name="summary" className="input" rows={3} maxLength={1000} defaultValue={d.summary} required /></Field>
      <Field label="決議"><textarea name="decision" className="input" rows={2} maxLength={1000} defaultValue={d.decision ?? ""} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="待辦事項"><input name="followUp" className="input" maxLength={500} defaultValue={d.followUp ?? ""} /></Field>
        <Field label="到期日"><input name="due" type="date" className="input" defaultValue={d.due} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="done" defaultChecked={d.done} /> 已完成</label>
    </>
  );
}

export function VisitCreate({ customers, owners, defaults }: { customers: Opt[]; owners: Opt[] | null; defaults: VisitDefaults }) {
  return (
    <FormModal trigger={<><Plus size={15} />新增拜訪/待辦</>} triggerClassName="btn-primary" title="新增拜訪/待辦" action={saveVisit} wide>
      <Fields d={defaults} customers={customers} owners={owners} />
    </FormModal>
  );
}

export function VisitEdit({ d, customers, owners }: { d: VisitDefaults; customers: Opt[]; owners: Opt[] | null }) {
  return (
    <FormModal trigger={<Pencil size={14} />} triggerClassName="btn-ghost !p-1.5" title="編輯拜訪/待辦" action={saveVisit} wide>
      <Fields d={d} customers={customers} owners={owners} />
    </FormModal>
  );
}

export function DoneToggle({ id, done }: { id: string; done: boolean }) {
  return (
    <ActionButton action={() => toggleVisitDone(id, !done)} className="btn-ghost !p-1" title={done ? "標為未完成" : "標為完成"}>
      <input type="checkbox" checked={done} readOnly className="pointer-events-none h-4 w-4" aria-label="完成" />
    </ActionButton>
  );
}

export function VisitDelete({ id }: { id: string }) {
  return (
    <ActionButton action={() => deleteVisit(id)} className="btn-ghost !p-1.5 text-red-600" confirmText="確定刪除此筆紀錄？" title="刪除"><Trash2 size={14} /></ActionButton>
  );
}
