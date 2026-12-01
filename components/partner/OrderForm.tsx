"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { formatAsp, formatCurrency } from "@/lib/format";
import BulkPasteDropzone, { type ParsedGridResult } from "@/components/ui/BulkPasteDropzone";
import { ORDER_PASTE_COLUMNS } from "@/lib/import/type-columns";

type Product = { id: string; model: string; description: string | null; package: string | null };
type Customer = { id: string; name: string; nameZh: string | null };
type Row = { key: number; model: string; qty: string };
type Quoted = { productId: string; qty: number; unitPrice: number; lineTotal: number };
type QuoteRes = { ok: true; lines: Quoted[]; total: number } | { ok: false; error: string };
type SubmitRes = { ok: true; message?: string; id?: string } | { ok: false; error: string };

const usd = (n: number) => `US$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * 多行下單。價格欄位為唯讀，由伺服器試算；送出時只傳 productId / qty / customerId，
 * 伺服器會重新計算（即使 client 被竄改也不影響價格）。
 */
export default function OrderForm({ products, customers, quote, submit, accent, base, parseFileAction }: {
  products: Product[]; customers: Customer[]; accent: string; base: string;
  quote: (input: unknown) => Promise<QuoteRes>; submit: (input: unknown) => Promise<SubmitRes>;
  parseFileAction?: (fd: FormData) => Promise<ParsedGridResult>;
}) {
  const router = useRouter();
  const byModel = new Map(products.map((p) => [p.model.toUpperCase(), p]));
  const [rows, setRows] = useState<Row[]>([{ key: 1, model: "", qty: "" }]);
  const [customerId, setCustomerId] = useState("");
  const [note, setNote] = useState("");
  const [priced, setPriced] = useState<Record<number, Quoted>>({});
  const [total, setTotal] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const seq = useRef(1);
  const reqId = useRef(0);

  const valid = rows.map((r) => ({ r, p: byModel.get(r.model.trim().toUpperCase()), q: Number(r.qty) })).filter((x) => x.p && Number.isInteger(x.q) && x.q > 0);
  // 選了料號但還沒填數量時，先以數量 1 試算，讓單價立即帶出（小計／總計只算有數量的行）
  const priceable = rows.map((r) => ({ r, p: byModel.get(r.model.trim().toUpperCase()), q: Number(r.qty) > 0 ? Number(r.qty) : 1 })).filter((x) => x.p && Number.isInteger(x.q) && x.q > 0);
  const sig = JSON.stringify([priceable.map((x) => [x.r.key, x.p!.id, x.q]), customerId]);

  useEffect(() => {
    if (priceable.length === 0) { setPriced({}); setTotal(null); setErr(null); return; }
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      const res = await quote({ customerId: customerId || undefined, lines: priceable.map((x) => ({ productId: x.p!.id, qty: x.q })) });
      if (id !== reqId.current) return; // 較舊的回應丟棄
      if (!res.ok) { setErr(res.error); setPriced({}); setTotal(null); return; }
      setErr(null);
      const m: Record<number, Quoted> = {};
      priceable.forEach((x, i) => { m[x.r.key] = res.lines[i]; });
      const withQty = priceable.filter((x) => Number(x.r.qty) > 0);
      setPriced(m); setTotal(withQty.length ? Math.round(withQty.reduce((a, x) => a + (m[x.r.key]?.lineTotal ?? 0), 0) * 10000) / 10000 : null);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const upd = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const unknownModel = (r: Row) => r.model.trim() !== "" && !byModel.has(r.model.trim().toUpperCase());

  function onSubmit() {
    setErr(null);
    if (valid.length !== rows.filter((r) => r.model.trim() || r.qty.trim()).length || valid.length === 0) { setErr("請確認每一行都選了清單中的料號並填入正整數數量"); return; }
    start(async () => {
      const res = await submit({ customerId: customerId || undefined, note: note || undefined, lines: valid.map((x) => ({ productId: x.p!.id, qty: x.q })) });
      if (!res.ok) { setErr(res.error); return; }
      router.push(res.id ? `${base}/orders/${res.id}` : `${base}/orders`);
    });
  }

  const productOptions = products.map((p) => ({
    value: p.model,
    label: p.model,
    sublabel: p.package ?? p.description ?? undefined,
    searchText: `${p.model} ${p.package ?? ""} ${p.description ?? ""}`,
  }));

  return (
    <div className="space-y-4">
      <label className="block max-w-md text-sm text-slate-600">終端客戶（可選；套用客戶專屬特價）
        <div className="mt-1">
          <SearchSelect
            name="customerId"
            value={customerId}
            allowEmpty
            emptyLabel="不指定"
            allowClear
            placeholder="搜尋客戶名稱"
            inputClassName="min-h-[40px] text-base md:min-h-0 md:text-sm"
            options={customers.map((c) => ({
              value: c.id,
              label: c.nameZh ? `${c.name}（${c.nameZh}）` : c.name,
              searchText: `${c.name} ${c.nameZh ?? ""}`,
            }))}
            onChange={setCustomerId}
          />
        </div>
      </label>
      <div>
        <button type="button" className="btn-ghost btn-sm min-h-[40px] md:min-h-0" onClick={() => setPasteOpen((v) => !v)}>從 Excel 貼上多列 / 上傳清單</button>
        {pasteNote && <p className="mt-1 text-xs text-slate-600">{pasteNote}</p>}
        {pasteOpen && parseFileAction && (
          <div className="mt-2 rounded-lg border border-slate-200 p-3">
            <BulkPasteDropzone
              columns={ORDER_PASTE_COLUMNS}
              hint="欄位：料號、數量，客戶為選填。無法辨識的料號會標紅，請在下方表格改選上架料號。"
              parseFile={async (file) => { const fd = new FormData(); fd.set("file", file); return parseFileAction(fd); }}
              validateRow={(r) => {
                const e: string[] = [];
                if (!(r.model ?? "").trim()) e.push("缺少料號");
                else if (!byModel.has((r.model ?? "").trim().toUpperCase())) e.push("無法辨識的料號");
                if (!/^\d+$/.test((r.qty ?? "").trim()) || Number(r.qty) <= 0) e.push("數量須為正整數");
                const name = (r.customer ?? "").trim();
                if (name) {
                  const hits = customers.filter((c) => [c.name, c.nameZh].some((n) => n && n.normalize("NFKC").trim().toLowerCase() === name.normalize("NFKC").trim().toLowerCase()));
                  if (!hits.length) e.push("無法辨識的客戶");
                  if (hits.length > 1) e.push("客戶名稱對應到多筆");
                }
                return e;
              }}
              confirmLabel="帶入下單表格"
              onConfirm={(recs) => {
                const next = recs.map((r) => ({ key: ++seq.current, model: (r.model ?? "").trim(), qty: (r.qty ?? "").trim() }));
                const names = [...new Set(recs.map((r) => (r.customer ?? "").trim()).filter(Boolean))];
                let note: string | null = null;
                if (names.length) {
                  const matched = names.map((name) => customers.find((c) => [c.name, c.nameZh].some((n) => n && n.normalize("NFKC").trim().toLowerCase() === name.normalize("NFKC").trim().toLowerCase()))).filter(Boolean);
                  if (matched[0]) {
                    setCustomerId(matched[0]!.id);
                    note = names.length > 1 ? `已帶入客戶「${matched[0]!.name}」；一張訂單只能選一個客戶，其餘列的客戶已忽略。` : `已帶入客戶「${matched[0]!.name}」`;
                  }
                }
                setRows(next.length ? next : rows);
                setPasteNote(note);
                setPasteOpen(false);
              }}
            />
          </div>
        )}
      </div>

      {/* 手機版：每一列料號改為卡片式堆疊 */}
      <div className="space-y-3 md:hidden">
        {rows.map((r, idx) => {
          const q = priced[r.key];
          return (
            <div key={r.key} className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">料號 #{idx + 1}</span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-red-50 hover:text-red-600"
                    aria-label="刪除此行"
                    onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))}
                  >
                    ✕ 移除
                  </button>
                )}
              </div>
              <div>
                <span className="label">IC 料號</span>
                <SearchSelect
                  name={`model_mobile_${r.key}`}
                  value={byModel.has(r.model.trim().toUpperCase()) ? r.model : ""}
                  placeholder="搜尋 IC 料號"
                  inputClassName="min-h-[40px] text-base"
                  options={productOptions}
                  onChange={(v) => upd(r.key, { model: v })}
                />
                {unknownModel(r) && <div className="mt-1 text-xs text-red-600">無法辨識「{r.model}」，請改選上架料號</div>}
              </div>
              <div>
                <label className="label" htmlFor={`qty_mobile_${r.key}`}>數量</label>
                <input
                  id={`qty_mobile_${r.key}`}
                  className="input min-h-[40px] text-right text-base"
                  inputMode="numeric"
                  value={r.qty}
                  onChange={(e) => upd(r.key, { qty: e.target.value.replace(/[^0-9]/g, "").slice(0, 9) })}
                  aria-label="數量"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-white px-3 py-2 text-sm">
                <div>
                  <div className="text-[11px] text-slate-500">單價（US$）</div>
                  <div className="mt-0.5 font-medium tabular-nums text-slate-800" data-testid="unit-price-mobile">{q ? formatAsp(q.unitPrice) : "—"}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500">小計（US$）</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-slate-800">{q && Number(r.qty) > 0 ? formatCurrency(q.lineTotal) : "—"}</div>
                </div>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="btn-secondary min-h-[44px] w-full text-base"
          disabled={rows.length >= 50}
          onClick={() => setRows((rs) => [...rs, { key: ++seq.current, model: "", qty: "" }])}
        >
          ＋ 新增一行
        </button>
      </div>

      {/* 平板／桌面版：表格排列 */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead className="bg-slate-50"><tr><th className="th">IC 料號</th><th className="th w-32 text-right">數量</th><th className="th w-32 text-right">單價（USD）</th><th className="th w-36 text-right">小計（USD）</th><th className="th w-12" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const q = priced[r.key];
              return (
                <tr key={r.key}>
                  <td className="td">
                    <SearchSelect
                      name={`model_${r.key}`}
                      value={byModel.has(r.model.trim().toUpperCase()) ? r.model : ""}
                      placeholder="搜尋 IC 料號"
                      options={productOptions}
                      onChange={(v) => upd(r.key, { model: v })}
                    />
                    {unknownModel(r) && <div className="mt-1 text-xs text-red-600">無法辨識「{r.model}」，請改選上架料號</div>}
                  </td>
                  <td className="td"><input className="input text-right" inputMode="numeric" value={r.qty} onChange={(e) => upd(r.key, { qty: e.target.value.replace(/[^0-9]/g, "").slice(0, 9) })} aria-label="數量" /></td>
                  <td className="td text-right tabular-nums" data-testid="unit-price">{q ? formatAsp(q.unitPrice) : "—"}</td>
                  <td className="td text-right tabular-nums">{q && Number(r.qty) > 0 ? formatCurrency(q.lineTotal) : "—"}</td>
                  <td className="td"><button type="button" className="text-slate-400 hover:text-red-600" aria-label="刪除此行" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))}>✕</button></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td className="td" colSpan={3}><button type="button" className="btn-secondary" disabled={rows.length >= 50} onClick={() => setRows((rs) => [...rs, { key: ++seq.current, model: "", qty: "" }])}>＋ 新增一行</button></td><td className="td text-right text-base font-bold tabular-nums">{total === null ? "—" : formatCurrency(total)}</td><td /></tr></tfoot>
        </table>
      </div>
      <p className="text-xs text-slate-500">單價由系統依您的進貨價計算，無法修改；實際金額以送出時重新計算為準。</p>
      <label className="block text-sm text-slate-600">給原廠的備註（可空）<textarea className="input mt-1 min-h-[80px] text-base md:min-h-0 md:text-sm" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <div className="sticky bottom-0 z-20 flex flex-col gap-2 border-t border-slate-200 bg-white/95 py-3 backdrop-blur md:static md:flex-row md:items-center md:border-0 md:bg-transparent md:p-0">
        <div className="flex items-center justify-between text-sm md:hidden">
          <span className="text-slate-600">訂單合計</span>
          <span className="text-lg font-bold tabular-nums text-slate-900">{total === null ? "—" : formatCurrency(total)}</span>
        </div>
        <button type="button" className="btn-primary min-h-[44px] w-full text-base md:min-h-0 md:w-auto md:text-sm" style={{ backgroundColor: accent }} disabled={pending} onClick={onSubmit}>{pending ? "送出中…" : "送出訂單"}</button>
      </div>
    </div>
  );
}
