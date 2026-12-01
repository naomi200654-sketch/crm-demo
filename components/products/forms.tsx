"use client";

import { ActionButton, Field, FormModal } from "@/components/ui";
import { createProduct, deleteProduct, updateProduct } from "@/app/actions/products";
import { PRODUCT_FAMILIES } from "@/lib/constants";

type P = { id: string; model: string; family: string; specLink: string | null; floorPrice: number; asp: number; isActive: boolean };

function Fields({ p }: { p?: P }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="產品型號 *"><input name="model" className="input font-mono" defaultValue={p?.model} required maxLength={40} /></Field>
        <Field label="產品系列 *">
          <input name="family" className="input" list="prod-fam" defaultValue={p?.family} required maxLength={40} />
          <datalist id="prod-fam">{PRODUCT_FAMILIES.map((f) => <option key={f} value={f} />)}</datalist>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="ASP (USD) *"><input name="asp" type="number" min={0} step="0.0001" className="input" defaultValue={p?.asp ?? 0} required /></Field>
        <Field label="底價 (USD) *" hint="內部欄位，代理商不可見"><input name="floorPrice" type="number" min={0} step="0.0001" className="input" defaultValue={p?.floorPrice ?? 0} required /></Field>
      </div>
      <Field label="規格連結"><input name="specLink" type="url" className="input" defaultValue={p?.specLink ?? ""} maxLength={300} placeholder="https://" /></Field>
      {p && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={p.isActive} /> 啟用</label>}
    </>
  );
}

export function ProductCreate() {
  return <FormModal trigger="＋ 新增產品" title="新增產品" action={createProduct} triggerClassName="btn-primary"><Fields /></FormModal>;
}

export function ProductRowActions({ p }: { p: P }) {
  return (
    <div className="flex justify-end gap-1">
      <FormModal trigger="編輯" title={`編輯 ${p.model}`} action={(fd) => updateProduct(p.id, fd)} triggerClassName="btn-ghost"><Fields p={p} /></FormModal>
      <ActionButton className="btn-ghost text-red-600" confirmText={`確定刪除 ${p.model}？已被引用者將改為停用。`} action={() => deleteProduct(p.id)}>刪除</ActionButton>
    </div>
  );
}
