"use client";

import { useState, useTransition } from "react";
import { calcLineTotal, formatAsp, formatCurrency, roundUnitPrice } from "@/lib/format";
import { useRouter } from "next/navigation";
import { Field, type ActionResult } from "@/components/ui";
import { SearchSelect } from "@/components/ui/SearchSelect";

export type QCustomer = { id: string; name: string; nameZh: string | null };
export type QProduct = { id: string; model: string; family: string; asp: number; floorPrice: number };
export type QOpp = { id: string; customerId: string; label: string };
export type QDefaults = { customerId?: string; opportunityId?: string | null; productId?: string; qty?: number; price?: number; date?: string; note?: string | null; erpDocType?: string | null; erpDocNo?: string | null; erpCustomerCode?: string | null };

/** 報價 / 訂單表單（整頁）。成功後導向詳情頁；單價低於底價時即時提示（內部欄位，僅內部角色載入） */
export default function QuoteForm({ kind, customers, products, opps, defaults = {}, action, submitLabel }: {
  kind: "QUOTE" | "ORDER"; customers: QCustomer[]; products: QProduct[]; opps: QOpp[]; defaults?: QDefaults;
  action: (fd: FormData) => Promise<ActionResult>; submitLabel: string;
}) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(defaults.customerId ?? "");
  const [productId, setProductId] = useState(defaults.productId ?? "");
  const [price, setPrice] = useState(String(defaults.price ?? ""));
  const [qty, setQty] = useState(defaults.qty != null ? String(defaults.qty) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const product = products.find((p) => p.id === productId);
  const below = kind === "QUOTE" && product && price !== "" && roundUnitPrice(Number(price)) < roundUnitPrice(product.floorPrice);

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      try {
        const r = await action(fd);
        if (r.ok) router.push(r.message ? `/quotes/${r.message}` : "/quotes");
        else setError(r.error);
      } catch (e) {
        setError(e instanceof Error ? e.message : "發生未知錯誤");
      }
    });
  }

  return (
    <form action={submit} className="card max-w-2xl space-y-3 p-5">
      <Field label="客戶 *">
        <SearchSelect
          name="customerId"
          value={customerId}
          required
          placeholder="搜尋客戶名稱"
          options={customers.map((c) => ({
            value: c.id,
            label: c.nameZh ? `${c.name}（${c.nameZh}）` : c.name,
            searchText: `${c.name} ${c.nameZh ?? ""}`,
          }))}
          onChange={setCustomerId}
        />
      </Field>
      <Field label="關聯商機（選填）">
        <select name="opportunityId" className="input" defaultValue={defaults.opportunityId ?? ""} key={customerId}>
          <option value="">（無）</option>
          {opps.filter((o) => o.customerId === customerId).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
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
        <Field label="日期 *"><input name="date" type="date" className="input" defaultValue={defaults.date} required /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="數量 *"><input name="qty" type="number" min={1} step={1} className="input" value={qty} onChange={(e) => setQty(e.target.value)} required /></Field>
        <Field label="單價 (USD) *"><input name="price" type="number" min={0} step="0.0001" className="input" value={price} onChange={(e) => setPrice(e.target.value)} required /></Field>
      </div>
      {(() => {
        const qn = Number(qty); const pn = Number(price);
        const ready = Number.isFinite(qn) && Number.isFinite(pn) && qn > 0 && pn >= 0 && qty !== "" && price !== "";
        return ready ? (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            單價 {formatAsp(pn)} × 數量 {qn.toLocaleString("en-US")} ＝ <span className="font-semibold tabular-nums">{formatCurrency(calcLineTotal(pn, qn))}</span>
          </div>
        ) : null;
      })()}
      {product && kind === "QUOTE" && <p className="text-xs text-slate-500">參考：ASP {formatAsp(product.asp)}・底價 {formatAsp(product.floorPrice)}（內部資訊）</p>}
      {below && <p className="rounded-lg bg-purple-50 px-3 py-2 text-sm text-purple-800">單價低於底價，送出後狀態為「待處長核准」。</p>}
      <div className="grid grid-cols-3 gap-3">
        <Field label="單別（ERP）"><input name="erpDocType" className="input" maxLength={40} placeholder="例：2101報價單" defaultValue={defaults.erpDocType ?? ""} /></Field>
        <Field label="單號（ERP）"><input name="erpDocNo" className="input" maxLength={40} defaultValue={defaults.erpDocNo ?? ""} /></Field>
        <Field label="客戶代號"><input name="erpCustomerCode" className="input" maxLength={20} placeholder="例：C-DEMO-01" defaultValue={defaults.erpCustomerCode ?? ""} /></Field>
      </div>
      <Field label="備註"><textarea name="note" className="input" rows={2} maxLength={500} defaultValue={defaults.note ?? ""} /></Field>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => router.back()}>取消</button>
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? "處理中…" : submitLabel}</button>
      </div>
    </form>
  );
}
