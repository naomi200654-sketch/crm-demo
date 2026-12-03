"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { SearchSelect } from "@/components/ui/SearchSelect";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import { OPENING_COLUMNS, POS_UPLOAD_COLUMNS, REGISTRATION_COLUMNS } from "@/lib/import/type-columns";

export type PartnerResult = { ok: true; message?: string; dup?: boolean; errors?: { row: number; reason: string }[]; totalErrors?: number } | { ok: false; error: string; errors?: { row: number; reason: string }[]; totalErrors?: number };

/** 代理商入口通用表單：呼叫 server action，顯示成功/錯誤（含整檔退回時的逐列錯誤） */
export function PartnerForm({ action, children, submit = "送出", resetOnOk = true }: {
  action: (fd: FormData) => Promise<PartnerResult>; children: React.ReactNode; submit?: string; resetOnOk?: boolean; accent?: string;
}) {
  const [res, setRes] = useState<PartnerResult | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      className="space-y-3"
      action={(fd) => start(async () => {
        try {
          const r = await action(fd);
          setRes(r);
          if (r.ok && resetOnOk) ref.current?.reset();
        } catch (e) {
          setRes({ ok: false, error: e instanceof Error ? e.message : "發生未知錯誤" });
        }
      })}
    >
      {children}
      {res && res.ok && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${res.dup ? "bg-amber-50 text-amber-800" : "bg-green-50 text-green-800"}`}>{res.message ?? "已完成"}</p>
      )}
      {res && !res.ok && (
        <div role="alert" className="space-y-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          <p>{res.error}</p>
          {res.errors && res.errors.length > 0 && (
            <div className="max-h-60 overflow-auto rounded bg-white p-2 text-xs text-slate-700">
              <table className="w-full"><thead><tr><th className="pr-3 text-left">列號</th><th className="text-left">原因</th></tr></thead>
                <tbody>{res.errors.map((e, i) => <tr key={i}><td className="pr-3 align-top tabular-nums">{e.row || "—"}</td><td>{e.reason}</td></tr>)}</tbody></table>
              {res.totalErrors && res.totalErrors > res.errors.length ? <p className="mt-1 text-slate-500">…共 {res.totalErrors} 個錯誤，僅列出前 {res.errors.length} 個</p> : null}
            </div>
          )}
        </div>
      )}
      <button type="submit" disabled={pending} className="btn-primary">{pending ? "處理中…" : submit}</button>
    </form>
  );
}

const Lbl = ({ t, children, hint }: { t: string; children: React.ReactNode; hint?: string }) => (
  <div><label className="label">{t}</label>{children}{hint && <p className="mt-1 text-[11px] text-slate-400">{hint}</p>}</div>
);

const APPLICATIONS = ["耳機", "電競耳機", "藍牙／無線耳機", "音箱／喇叭", "車載音響", "麥克風／直播設備", "會議系統", "筆電／PC 音效", "USB 音效卡／DAC", "家電／IoT"];
const OPENING_REASONS = ["盤點差異", "期初填寫錯誤", "退貨", "樣品／借出", "報廢"];

/** 常用選項下拉＋「其他（自行填寫）」：選其他才出現輸入框 */
function PickOrOther({ name, options, required, placeholder, maxLength = 120, label }: { name: string; options: string[]; required?: boolean; placeholder?: string; maxLength?: number; label: string }) {
  const [pick, setPick] = useState("");
  const ref = useRef<HTMLSelectElement>(null);
  // 表單送出後 reset 時一併清空
  useEffect(() => { const f = ref.current?.form; if (!f) return; const r = () => setPick(""); f.addEventListener("reset", r); return () => f.removeEventListener("reset", r); }, []);
  const other = pick === "__OTHER__";
  return (
    <div className="space-y-1">
      <select ref={ref} aria-label={label} name={other ? undefined : name} required={required} className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="" disabled={required}>請選擇</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__OTHER__">其他（自行填寫）</option>
      </select>
      {other && <input name={name} aria-label={`${label}（自行填寫）`} required={required} maxLength={maxLength} className="input" placeholder={placeholder ?? "請填寫"} />}
    </div>
  );
}

export function RegistrationForm({ action, accent, products = [] }: { action: (fd: FormData) => Promise<PartnerResult>; accent?: string; products?: { id: string; model: string }[] }) {
  return (
    <PartnerForm action={action} submit="送出報備" accent={accent}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Lbl t="客戶名稱（英文）*"><input name="nameEn" required maxLength={120} className="input" /></Lbl>
        <Lbl t="客戶名稱（中文）"><input name="nameZh" maxLength={120} className="input" /></Lbl>
        <Lbl t="聯絡窗口*"><input name="contactName" required maxLength={80} className="input" /></Lbl>
        <Lbl t="聯絡方式（Email / 電話）"><input name="contactInfo" maxLength={160} className="input" /></Lbl>
        <Lbl t="應用*"><PickOrOther name="application" label="應用" options={APPLICATIONS} required placeholder="例：智慧手錶" /></Lbl>
        <Lbl t="預估量（顆／年）*"><input name="estQty" type="number" required min={1} step={1} className="input" /></Lbl>
        <Lbl t="預計使用料號" hint="可留空">
          <SearchSelect name="productModel" allowEmpty emptyLabel="（尚未決定）" placeholder="搜尋料號" options={products.map((p) => ({ value: p.model, label: p.model, searchText: p.model }))} />
          <details className="mt-1 text-xs"><summary className="cursor-pointer text-slate-500">清單沒有（新料號）？手動輸入</summary>
            <input name="productModelOther" aria-label="手動輸入預計料號" maxLength={60} className="input mt-1" placeholder="例：新開發料號" /></details>
        </Lbl>
        <Lbl t="預估單價（US$）" hint="兩位小數，例：0.45"><input name="targetPrice" inputMode="decimal" maxLength={20} className="input" placeholder="0.00" /></Lbl>
        <Lbl t="專案名稱"><input name="projectName" maxLength={120} className="input" /></Lbl>
      </div>
    </PartnerForm>
  );
}

/** 伺服器端傳入的 server action（只能傳可序列化的 action，不能傳一般函式）→ 轉成元件要的檔案解析函式 */
function toFileParser(action: (fd: FormData) => Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }>) {
  return async (file: File) => { const fd = new FormData(); fd.set("file", file); return action(fd); };
}

export function RegistrationBatchForm({ action, parseFileAction, templateHref, accent }: {
  action: (rows: Record<string, string>[]) => Promise<PartnerResult>;
  parseFileAction: (fd: FormData) => Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }>;
  templateHref?: string; accent?: string;
}) {
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<PartnerResult | null>(null);
  return (
    <details className="rounded-lg border border-slate-200 p-3" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-sm font-medium text-slate-800">批次報備（Excel 貼上／上傳）</summary>
      <div className="mt-3 space-y-2">
        <BulkPasteDropzone
          columns={REGISTRATION_COLUMNS}
          templateHref={templateHref}
          templateLabel="下載 Excel 範本"
          hint="貼上或上傳多筆客戶名稱與備註欄位，預覽檢核後一次送出。"
          parseFile={toFileParser(parseFileAction!)}
          validateRow={(r) => {
            const e: string[] = [];
            if (!(r.nameEn ?? "").trim()) e.push("缺少客戶名稱（英文）");
            if (!(r.contactName ?? "").trim()) e.push("缺少聯絡窗口");
            if (!(r.application ?? "").trim()) e.push("缺少應用");
            if (!/^\d+$/.test((r.estQty ?? "").trim()) || Number(r.estQty) <= 0) e.push("預估量須為正整數");
            const tp = (r.targetPrice ?? "").trim().replace(/^US\$/i, "").replace(/,/g, "");
            if (tp && !(/^\d+(\.\d+)?$/.test(tp) && Number(tp) > 0)) e.push("預估單價需為大於 0 的數字（US$）");
            return e;
          }}
          confirmLabel="確認送出報備"
          onConfirm={async (recs) => { setRes(await action(recs)); }}
        />
        {res && res.ok && <p className="text-sm text-green-800">{res.message}</p>}
        {res && !res.ok && <p className="text-sm text-red-700">{res.error}</p>}
      </div>
    </details>
  );
}

export function OpeningForm({ action, products, parseFileAction, templateHref, accent }: {
  action: (fd: FormData) => Promise<PartnerResult>; products: { id: string; model: string; family: string }[];
  parseFileAction?: (fd: FormData) => Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }>;
  templateHref?: string; accent?: string;
}) {
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [pasteOpen, setPasteOpen] = useState(false);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const byModel = new Map(products.map((p) => [p.model.trim().toUpperCase(), p.id]));
  return (
    <PartnerForm action={action} submit="送出並鎖定期初庫存" resetOnOk={false} accent={accent}>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">期初庫存只能首次填寫，<b>送出後即鎖定</b>；之後修改需提出申請並由業務確認。沒有庫存的型號請留空（或填 0）。</p>
      {parseFileAction && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPasteOpen((v) => !v)}>從 Excel 貼上／上傳期初庫存</button>
            {templateHref && <a href={templateHref} className="btn-ghost btn-sm">下載 Excel 範本</a>}
          </div>
          {unmatched.length > 0 && <p className="text-sm text-amber-800">以下型號未對應到系統料號，未帶入：{unmatched.join("、")}</p>}
          {pasteOpen && (
            <BulkPasteDropzone
              columns={OPENING_COLUMNS}
              parseFile={toFileParser(parseFileAction!)}
              validateRow={(r) => {
                const e: string[] = [];
                if (!(r.model ?? "").trim()) e.push("缺少型號");
                if ((r.qty ?? "").trim() && (!/^\d+$/.test((r.qty ?? "").trim()))) e.push("數量須為 0 或正整數");
                return e;
              }}
              confirmLabel="帶入型號欄位"
              onConfirm={(recs) => {
                const next = { ...qtys };
                const miss: string[] = [];
                for (const r of recs) {
                  const id = byModel.get((r.model ?? "").trim().toUpperCase());
                  if (!id) miss.push((r.model ?? "").trim());
                  else next[id] = (r.qty ?? "").trim();
                }
                setQtys(next);
                setUnmatched(miss);
                setPasteOpen(false);
              }}
            />
          )}
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {products.map((p) => (
          <label key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
            <span><span className="font-medium">{p.model}</span> <span className="text-xs text-slate-400">{p.family}</span></span>
            <input name={`qty_${p.id}`} type="number" min={0} step={1} className="input !w-28 text-right" placeholder="0" value={qtys[p.id] ?? ""} onChange={(e) => setQtys((q) => ({ ...q, [p.id]: e.target.value }))} />
          </label>
        ))}
      </div>
    </PartnerForm>
  );
}

export function OpeningChangeForm({ action, products, accent }: { action: (fd: FormData) => Promise<PartnerResult>; products: { productId: string; model: string; qty: number }[]; accent?: string }) {
  return (
    <PartnerForm action={action} submit="提出修改申請" accent={accent}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Lbl t="產品型號">
          <SearchSelect name="productId" required placeholder="搜尋料號" options={products.map((p) => ({ value: p.productId, label: `${p.model}（目前 ${p.qty}）`, searchText: p.model }))} />
        </Lbl>
        <Lbl t="修改後數量"><input name="newQty" type="number" required min={0} step={1} className="input" /></Lbl>
        <Lbl t="修改原因*"><PickOrOther name="reason" label="修改原因" options={OPENING_REASONS} required maxLength={300} placeholder="請說明原因" /></Lbl>
      </div>
    </PartnerForm>
  );
}

export function PosSingleForm({ action, customers, products, accent }: {
  action: (fd: FormData) => Promise<PartnerResult>; customers: { id: string; name: string; nameZh: string | null }[]; products: { id: string; model: string }[]; accent?: string;
}) {
  return (
    <PartnerForm action={action} submit="新增一筆" accent={accent}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Lbl t="客戶">
          <SearchSelect
            name="customerId"
            required
            placeholder="搜尋客戶名稱"
            options={customers.map((c) => ({
              value: c.id,
              label: c.nameZh ? `${c.name}（${c.nameZh}）` : c.name,
              searchText: `${c.name} ${c.nameZh ?? ""}`,
            }))}
          />
        </Lbl>
        <Lbl t="產品型號">
          <SearchSelect
            name="productId"
            required
            placeholder="搜尋料號"
            options={products.map((p) => ({ value: p.id, label: p.model, searchText: p.model }))}
          />
        </Lbl>
        <Lbl t="數量"><input name="qty" type="number" required min={1} step={1} className="input" /></Lbl>
        <Lbl t="銷售日期"><input name="saleDate" type="date" required className="input" /></Lbl>
      </div>
    </PartnerForm>
  );
}

export function PosUploadForm({ parseFileAction, importRecords, distributorCode, customers, products, templateHref, accent }: {
  parseFileAction: (fd: FormData) => Promise<{ ok: true; rows: string[][] } | { ok: false; error: string }>;
  importRecords: (rows: { distributor?: string; customer: string; model: string; qty: string; saleDate: string }[]) => Promise<PartnerResult>;
  distributorCode: string;
  customers: { id: string; name: string; nameZh: string | null }[];
  products: { id: string; model: string }[];
  templateHref?: string; accent?: string;
}) {
  const [res, setRes] = useState<PartnerResult | null>(null);
  const nk = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const byCust = new Map<string, string[]>();
  for (const c of customers) for (const n of [c.name, c.nameZh]) if (n) byCust.set(nk(n), [...new Set([...(byCust.get(nk(n)) ?? []), c.id])]);
  const byModel = new Map(products.map((p) => [nk(p.model), p.id]));
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">先預覽檢核：錯列會標紅，可直接在畫面上改客戶、型號、數量、日期或略過該列，再確認送出。不必因單列打錯整檔退回。</p>
      <BulkPasteDropzone
        columns={POS_UPLOAD_COLUMNS}
        templateHref={templateHref}
        templateLabel="下載含範例的 Excel 範本"
        parseFile={toFileParser(parseFileAction!)}
        validateRow={(r) => {
          const e: string[] = [];
          const d = (r.distributor ?? "").trim();
          if (d && d.toLowerCase() !== distributorCode.toLowerCase()) e.push("Distributor 須為您的代理商代碼 " + distributorCode);
          if (!(r.customer ?? "").trim()) e.push("缺少客戶名稱");
          else {
            const ids = byCust.get(nk(r.customer));
            if (!ids) e.push("客戶不存在或不屬於您（請先完成報備）");
            else if (ids.length > 1) e.push("客戶名稱對應到多筆，請用完整名稱");
          }
          if (!(r.model ?? "").trim()) e.push("缺少產品型號");
          else if (!byModel.has(nk(r.model))) e.push("產品型號不存在");
          if (!/^\d+$/.test((r.qty ?? "").trim()) || Number(r.qty) <= 0) e.push("數量須為正整數");
          const dt = (r.saleDate ?? "").trim();
          const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(dt);
          if (!m) e.push("銷售日期格式不正確（YYYY-MM-DD）");
          else {
            const iso = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
            if (iso > today) e.push("銷售日期不可晚於今天");
          }
          return e;
        }}
        confirmLabel="確認送出"
        onConfirm={async (recs) => {
          const r = await importRecords(recs.map((x) => ({
            distributor: (x.distributor ?? "").trim() || distributorCode,
            customer: x.customer ?? "", model: x.model ?? "", qty: x.qty ?? "", saleDate: x.saleDate ?? "",
          })));
          setRes(r);
        }}
      />
      {res && res.ok && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{res.message}</p>}
      {res && !res.ok && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{res.error}</p>}
    </div>
  );
}

export function DocUploadForm({ action, types, accent }: { action: (fd: FormData) => Promise<PartnerResult>; types: [string, string][]; accent?: string }) {
  return (
    <PartnerForm action={action} submit="上傳" accent={accent}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Lbl t="文件類型">
          <select name="type" required className="input" defaultValue="">
            <option value="" disabled>請選擇</option>
            {types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Lbl>
        <Lbl t="期間" hint="YYYY-MM（月）、YYYY-Qn（季）或 YYYY-Www（週），例：2026-10、2026-Q3、2026-W44">
          <input name="period" required maxLength={8} className="input" placeholder="2026-10" />
        </Lbl>
        <Lbl t="備註"><input name="note" maxLength={300} className="input" /></Lbl>
      </div>
      <Lbl t="檔案（.xlsx .xls .csv .pdf，20MB 以內）"><input name="file" type="file" required accept=".xlsx,.xls,.csv,.pdf" className="input" /></Lbl>
    </PartnerForm>
  );
}
