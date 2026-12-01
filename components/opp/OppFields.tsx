"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { APPLICATIONS, COMPETITORS } from "@/lib/constants";
import { calcLineTotal, formatAsp, formatCurrency, formatNumber } from "@/lib/format";

export type OptCustomer = { id: string; name: string; nameZh: string | null };
export type OptProduct = { id: string; model: string; family: string; asp: number };
export type OptStage = { id: string; name: string; probability: number; isLost: boolean };
export type OptUser = { id: string; name: string };
export type OppDefaults = {
  customerId?: string; productId?: string; application?: string | null; stageId?: string; qty?: number; price?: number;
  closeMonth?: string; ownerId?: string; nextStep?: string | null; competitor?: string | null; lostReason?: string | null; latestProgress?: string | null;
  probability?: number;
};

/** 新增 / 編輯商機共用欄位。withStage：新增時可選階段；編輯時階段另以「變更階段」處理 */
export function OppFields({ customers, products, stages, users, defaults = {}, withStage, withOwner, showLost }: {
  customers: OptCustomer[]; products: OptProduct[]; stages: OptStage[]; users: OptUser[];
  defaults?: OppDefaults; withStage: boolean; withOwner: boolean; showLost?: boolean;
}) {
  const [productId, setProductId] = useState(defaults.productId ?? "");
  const [price, setPrice] = useState(String(defaults.price ?? ""));
  const [qty, setQty] = useState(defaults.qty != null ? String(defaults.qty) : "");
  const [stageId, setStageId] = useState(defaults.stageId ?? stages[0]?.id ?? "");
  const lost = withStage ? !!stages.find((s) => s.id === stageId)?.isLost : !!showLost;
  const qn = Number(qty);
  const pn = Number(price);
  const ready = Number.isFinite(qn) && Number.isFinite(pn) && qn >= 0 && pn >= 0 && qty !== "" && price !== "";
  const amount = ready ? calcLineTotal(pn, qn) : null;
  const prob = withStage
    ? (stages.find((s) => s.id === stageId)?.probability ?? 0)
    : (defaults.probability ?? 0);
  const weighted = amount != null ? Math.round(amount * prob + 1e-9) / 100 : null;

  return (
    <>
      <Field label="客戶 *">
        <SearchSelect
          name="customerId"
          defaultValue={defaults.customerId ?? ""}
          required
          placeholder="搜尋客戶名稱"
          options={customers.map((c) => ({
            value: c.id,
            label: c.nameZh ? `${c.name}（${c.nameZh}）` : c.name,
            searchText: `${c.name} ${c.nameZh ?? ""}`,
          }))}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="產品型號 *">
          <SearchSelect
            name="productId"
            value={productId}
            required
            placeholder="搜尋料號或系列"
            options={products.map((p) => ({
              value: p.id,
              label: p.model,
              sublabel: p.family,
              searchText: `${p.model} ${p.family}`,
            }))}
            onChange={(v) => {
              setProductId(v);
              const p = products.find((x) => x.id === v);
              if (p && !price) setPrice(String(p.asp));
            }}
          />
        </Field>
        <Field label="應用">
          <input name="application" className="input" list="opp-apps" defaultValue={defaults.application ?? ""} maxLength={80} />
          <datalist id="opp-apps">{APPLICATIONS.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
      </div>
      {withStage && (
        <Field label="階段 *">
          <select name="stageId" className="input" value={stageId} onChange={(e) => setStageId(e.target.value)} required>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.probability}%）</option>)}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="預估總量 *"><input name="qty" type="number" min={0} step={1} className="input" value={qty} onChange={(e) => setQty(e.target.value)} required /></Field>
        <Field label="單價 (USD) *"><input name="price" type="number" min={0} step="0.0001" className="input" value={price} onChange={(e) => setPrice(e.target.value)} required /></Field>
        <Field label="預計量產月 *"><input name="closeMonth" type="month" className="input" defaultValue={defaults.closeMonth ?? ""} required /></Field>
      </div>
      {amount != null && (
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <div>單價 {formatAsp(pn)} × 數量 {formatNumber(qn)} ＝ <span className="font-semibold tabular-nums">{formatCurrency(amount)}</span></div>
          {prob > 0 && weighted != null && (
            <div className="mt-0.5 text-xs text-slate-500">本階段加權預估營收（機率 {prob}%）＝ <span className="font-medium tabular-nums text-slate-700">{formatCurrency(weighted)}</span></div>
          )}
        </div>
      )}
      {withOwner && (
        <Field label="負責業務">
          <select name="ownerId" className="input" defaultValue={defaults.ownerId ?? ""}>
            <option value="">（沿用客戶負責業務）</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="競品">
        <input name="competitor" className="input" list="opp-comp" defaultValue={defaults.competitor ?? ""} maxLength={80} />
        <datalist id="opp-comp">{COMPETITORS.map((a) => <option key={a} value={a} />)}</datalist>
      </Field>
      <Field label="下一步"><textarea name="nextStep" className="input" rows={2} maxLength={300} defaultValue={defaults.nextStep ?? ""} /></Field>
      <Field label="最新進度" hint="儲存時會自動更新「最後更新日」"><textarea name="latestProgress" className="input" rows={2} maxLength={500} defaultValue={defaults.latestProgress ?? ""} /></Field>
      {lost && <Field label="失敗原因 *"><textarea name="lostReason" className="input" rows={2} maxLength={300} defaultValue={defaults.lostReason ?? ""} required /></Field>}
    </>
  );
}
