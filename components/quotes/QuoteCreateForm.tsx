"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/ui";
import { SearchSelect } from "@/components/ui/SearchSelect";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import { parseTabularFileAction } from "@/app/actions/tabular";
import { createQuotesBatchAction } from "@/app/actions/quotes";
import { calcLineTotal, formatAsp, formatCurrency, roundUnitPrice } from "@/lib/format";
import { QUOTE_LINE_COLUMNS } from "@/lib/import/type-columns";
import type { QCustomer, QOpp, QProduct } from "./QuoteForm";

type Line = { key: number; productId: string; qty: string; price: string };

export default function QuoteCreateForm({ kind, customers, products, opps, defaults }: {
  kind: "QUOTE" | "ORDER"; customers: QCustomer[]; products: QProduct[]; opps: QOpp[];
  defaults?: { customerId?: string; opportunityId?: string | null; date?: string; note?: string | null; erpDocType?: string | null; erpDocNo?: string | null; erpCustomerCode?: string | null; lines?: { productId?: string; qty?: number; price?: number }[] };
}) {
  const router = useRouter();
  const seq = useRef(1);
  const [customerId, setCustomerId] = useState(defaults?.customerId ?? "");
  const [lines, setLines] = useState<Line[]>(() => {
    const src = defaults?.lines?.length ? defaults.lines : [{ productId: "", qty: undefined, price: undefined }];
    return src.map((l) => ({ key: seq.current++, productId: l.productId ?? "", qty: l.qty != null ? String(l.qty) : "", price: l.price != null ? String(l.price) : "" }));
  });
  const [pasteOpen, setPasteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byModel = useMemo(() => new Map(products.map((p) => [p.model.trim().toUpperCase(), p])), [products]);

  const computed = lines.map((l) => {
    const p = products.find((x) => x.id === l.productId);
    const qty = Number(l.qty), price = Number(l.price);
    const ready = !!p && Number.isFinite(qty) && Number.isFinite(price) && qty > 0 && price >= 0 && l.qty !== "" && l.price !== "";
    const below = kind === "QUOTE" && p && ready && roundUnitPrice(price) < roundUnitPrice(p.floorPrice);
    return { ...l, product: p, ready, below, total: ready ? calcLineTotal(price, qty) : 0 };
  });
  const grand = computed.filter((l) => l.ready).reduce((a, l) => a + l.total, 0);
  const belowAny = computed.some((l) => l.below);

  const setLine = (key: number, patch: Partial<Line>) => setLines((rs) => rs.map((r) => r.key === key ? { ...r, ...patch } : r));

  const applyPaste = (recs: Record<string, string>[]) => {
    const next: Line[] = recs.map((r) => {
      const p = byModel.get((r.model ?? "").trim().toUpperCase());
      return { key: seq.current++, productId: p?.id ?? "", qty: (r.qty ?? "").trim(), price: (r.price ?? "").trim() || (p ? String(p.asp) : "") };
    });
    setLines(next.length ? next : lines);
    setPasteOpen(false);
  };

  function submit() {
    setError(null);
    start(async () => {
      const valid = computed.filter((l) => l.ready);
      if (!customerId) { setError("請選擇客戶"); return; }
      if (!valid.length) { setError("請至少填寫一筆有效料號、數量與單價"); return; }
      const fd = new FormData(document.getElementById("quote-create-form") as HTMLFormElement);
      const r = await createQuotesBatchAction({
        kind,
        customerId,
        opportunityId: String(fd.get("opportunityId") ?? "") || null,
        date: String(fd.get("date") ?? ""),
        note: String(fd.get("note") ?? "") || null,
        erpDocType: String(fd.get("erpDocType") ?? "") || null,
        erpDocNo: String(fd.get("erpDocNo") ?? "") || null,
        erpCustomerCode: String(fd.get("erpCustomerCode") ?? "") || null,
        lines: valid.map((l) => ({ productId: l.productId, qty: Number(l.qty), price: Number(l.price) })),
      });
      if (!r.ok) { setError(r.error); return; }
      if (r.ids.length === 1) router.push(`/quotes/${r.ids[0]}`);
      else router.push(`/quotes?created=${r.ids.length}`);
    });
  }

  return (
    <div className="space-y-4">
      <form id="quote-create-form" className="card max-w-4xl space-y-3 p-3 sm:p-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="客戶 *">
          <SearchSelect name="customerId" value={customerId} required placeholder="搜尋客戶名稱"
            options={customers.map((c) => ({ value: c.id, label: c.nameZh ? `${c.name}（${c.nameZh}）` : c.name, searchText: `${c.name} ${c.nameZh ?? ""}` }))}
            onChange={setCustomerId} />
        </Field>
        <Field label="關聯商機（選填，套用到本次全部列）">
          <select name="opportunityId" className="input" defaultValue={defaults?.opportunityId ?? ""} key={customerId}>
            <option value="">（無）</option>
            {opps.filter((o) => o.customerId === customerId).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="日期 *"><input name="date" type="date" className="input" defaultValue={defaults?.date} required /></Field>
          <div className="flex items-end sm:justify-end"><button type="button" className="btn-ghost btn-sm" onClick={() => setPasteOpen((v) => !v)}>從 Excel 貼上料號／數量／單價</button></div>
        </div>
        {pasteOpen && (
          <BulkPasteDropzone
            columns={QUOTE_LINE_COLUMNS}
            parseFile={async (file) => { const fd = new FormData(); fd.set("file", file); return parseTabularFileAction(fd); }}
            validateRow={(r) => {
              const e: string[] = [];
              if (!(r.model ?? "").trim()) e.push("缺少料號");
              else if (!byModel.has((r.model ?? "").trim().toUpperCase())) e.push("未知料號");
              if (!/^\d+$/.test((r.qty ?? "").trim()) || Number(r.qty) <= 0) e.push("數量須為正整數");
              if ((r.price ?? "").trim() && !Number.isFinite(Number(r.price))) e.push("單價須為數字");
              return e;
            }}
            confirmLabel="帶入表單"
            onConfirm={applyPaste}
          />
        )}
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50"><tr><th className="th">料號 *</th><th className="th text-right">數量 *</th><th className="th text-right">單價 (USD) *</th><th className="th text-right">小計</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {computed.map((l) => (
                <tr key={l.key} className={l.below ? "bg-purple-50" : ""}>
                  <td className="td min-w-[14rem]">
                    <SearchSelect name={`line_product_${l.key}`} value={l.productId} placeholder="搜尋料號"
                      options={products.map((p) => ({ value: p.id, label: p.model, sublabel: p.family, searchText: `${p.model} ${p.family}` }))}
                      onChange={(v) => {
                        const p = products.find((x) => x.id === v);
                        setLine(l.key, { productId: v, price: l.price || (p ? String(p.asp) : "") });
                      }} />
                    {l.product && kind === "QUOTE" && <p className="mt-1 text-[11px] text-slate-500">ASP {formatAsp(l.product.asp)}・底價 {formatAsp(l.product.floorPrice)}</p>}
                    {l.below && <p className="mt-1 text-[11px] text-purple-800">低於底價，此列送出後為「待處長核准」</p>}
                  </td>
                  <td className="td w-28"><input className="input text-right" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} /></td>
                  <td className="td w-32"><input className="input text-right" value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} /></td>
                  <td className="td text-right tabular-nums">{l.ready ? formatCurrency(l.total) : "—"}</td>
                  <td className="td"><button type="button" className="btn-ghost btn-sm" onClick={() => setLines((rs) => rs.length === 1 ? rs : rs.filter((x) => x.key !== l.key))}>刪除</button></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td className="td" colSpan={3}><button type="button" className="btn-secondary btn-sm" onClick={() => setLines((rs) => [...rs, { key: seq.current++, productId: "", qty: "", price: "" }])}>＋ 新增一列料號</button></td><td className="td text-right font-semibold tabular-nums">{formatCurrency(grand)}</td><td /></tr></tfoot>
          </table>
        </div>
        {belowAny && <p className="rounded-lg bg-purple-50 px-3 py-2 text-sm text-purple-800">有列單價低於底價，送出後該筆狀態為「待處長核准」。</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="單別（ERP）"><input name="erpDocType" className="input" maxLength={40} placeholder="例：2101報價單" defaultValue={defaults?.erpDocType ?? ""} /></Field>
          <Field label="單號（ERP）"><input name="erpDocNo" className="input" maxLength={40} defaultValue={defaults?.erpDocNo ?? ""} /></Field>
          <Field label="客戶代號"><input name="erpCustomerCode" className="input" maxLength={20} placeholder="例：C-DEMO-01" defaultValue={defaults?.erpCustomerCode ?? ""} /></Field>
        </div>
        <Field label="備註"><textarea name="note" className="input" rows={2} maxLength={500} defaultValue={defaults?.note ?? ""} /></Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => router.back()}>取消</button>
          <button type="submit" className="btn-primary" disabled={pending}>{pending ? "處理中…" : kind === "QUOTE" ? "建立報價" : "建立訂單"}</button>
        </div>
      </form>
    </div>
  );
}
