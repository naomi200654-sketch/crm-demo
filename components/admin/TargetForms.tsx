"use client";

import { Pencil, Plus } from "lucide-react";
import { Field, FormModal } from "@/components/ui";
import { saveTarget } from "@/app/actions/targets";

function Fields({ year, amount, placeholder, fixedYear }: { year?: number; amount?: number; placeholder: boolean; fixedYear: boolean }) {
  return (
    <>
      <Field label="年度 *">
        {fixedYear ? <><input type="hidden" name="year" value={year} /><div className="input bg-slate-100">{year}</div></> : <input name="year" type="number" min={2020} max={2100} className="input" defaultValue={year} required />}
      </Field>
      <Field label="目標金額 (USD) *"><input name="amount" type="number" min={0} step="1000" className="input" defaultValue={amount ?? 1000000} required /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isPlaceholder" defaultChecked={placeholder} /> 佔位值，非正式數字</label>
    </>
  );
}
export function TargetCreate({ nextYear }: { nextYear: number }) {
  return <FormModal trigger={<><Plus size={15} />新增年度</>} triggerClassName="btn-primary" title="新增年度目標" action={saveTarget}><Fields year={nextYear} placeholder fixedYear={false} /></FormModal>;
}
export function TargetEdit({ year, amount, isPlaceholder }: { year: number; amount: number; isPlaceholder: boolean }) {
  return <FormModal trigger={<><Pencil size={14} />編輯</>} triggerClassName="btn-secondary" title={`編輯 ${year} 年度目標`} action={saveTarget}><Fields year={year} amount={amount} placeholder={isPlaceholder} fixedYear /></FormModal>;
}
