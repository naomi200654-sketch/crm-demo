"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { formatAsp, formatCurrency, formatNumber } from "@/lib/format";
import BulkPasteDropzone, { type ParsedGridResult } from "@/components/ui/BulkPasteDropzone";
import { ORDER_PASTE_COLUMNS } from "@/lib/import/type-columns";

type Product = { id: string; model: string; description: string | null; package: string | null };
type Customer = { id: string; name: string; nameZh: string | null };
type Row = {
  key: number;
  customerId: string;
  unmatchedCustomerName?: string;
  model: string;
  qty: string;
};
type RowField = "customer" | "part" | "qty";
type TouchedFields = Partial<Record<RowField, boolean>>;
type Quoted = { productId: string; customerId: string | null; qty: number; unitPrice: number; lineTotal: number };
type QuoteRes = { ok: true; lines: Quoted[]; total: number } | { ok: false; error: string };
type SubmitRes = { ok: true; message?: string; id?: string } | { ok: false; error: string };

type PricedEntry = {
  quoted: Quoted;
  productId: string;
  customerId: string;
  qty: number;
};

type RowErrors = {
  customer?: string;
  part?: string;
  qty?: string;
};

type CustomerSubtotal = {
  customerId: string;
  label: string;
  lineCount: number;
  totalQty: number;
  subtotal: number;
  hasPriced: boolean;
  unpricedCount: number;
};

const MAX_ROWS = 50;
const MAX_QTY = 100_000_000;

function stripQtyCommas(raw: string): string {
  return raw.replace(/,/g, "");
}

function parsePositiveInt(raw: string): number | null {
  const s = stripQtyCommas(raw).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_QTY) return null;
  return n;
}

function getQtyError(raw: string): string | undefined {
  const s = stripQtyCommas(raw).trim();
  if (!/^\d+$/.test(s)) return "數量需為正整數";
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return "數量需為正整數";
  if (n > MAX_QTY || !Number.isSafeInteger(n)) return "數量不可超過 100,000,000";
  return undefined;
}

function roundMoney(n: number): number {
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9)) / 100;
}

function formatCustomerLabel(c: Customer): string {
  return c.nameZh ? `${c.name}（${c.nameZh}）` : c.name;
}

function formatCustomerShortName(c: Customer): string {
  return c.nameZh ? `${c.name} ${c.nameZh}` : c.name;
}

function isRowEmpty(r: Row): boolean {
  return (
    !r.customerId &&
    !(r.unmatchedCustomerName ?? "").trim() &&
    r.model.trim() === "" &&
    r.qty.trim() === ""
  );
}

/**
 * 多行下單：終端客戶放在每一行的第一欄，同一張訂單可同時下給多個終端客戶與多個 IC 料號。
 * 單價欄位為唯讀，由伺服器依「該行終端客戶 + 料號」自動試算；送出時每行各自傳送 customerId / productId / qty。
 */
export default function OrderForm({
  products,
  customers,
  quote,
  submit,
  base,
  parseFileAction,
}: {
  products: Product[];
  customers: Customer[];
  accent?: string;
  base: string;
  quote: (input: unknown) => Promise<QuoteRes>;
  submit: (input: unknown) => Promise<SubmitRes>;
  parseFileAction?: (fd: FormData) => Promise<ParsedGridResult>;
}) {
  const router = useRouter();

  const byModel = useMemo(
    () => new Map(products.map((p) => [p.model.toUpperCase(), p])),
    [products],
  );
  const customerById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: c.id,
        label: formatCustomerLabel(c),
        searchText: `${c.name} ${c.nameZh ?? ""}`,
      })),
    [customers],
  );

  const productOptions = useMemo(
    () =>
      products.map((p) => ({
        value: p.model,
        label: p.model,
        sublabel: p.package ?? p.description ?? undefined,
        searchText: `${p.model} ${p.package ?? ""} ${p.description ?? ""}`,
      })),
    [products],
  );

  const [rows, setRows] = useState<Row[]>([{ key: 1, customerId: "", model: "", qty: "" }]);
  const [touchedFields, setTouchedFields] = useState<Record<number, TouchedFields>>({});
  const [showEmptyErrors, setShowEmptyErrors] = useState(false);
  const [note, setNote] = useState("");
  const [priced, setPriced] = useState<Record<number, PricedEntry>>({});
  const [quoting, setQuoting] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoteRetryNonce, setQuoteRetryNonce] = useState(0);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [submitLocked, setSubmitLocked] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const seq = useRef(1);
  const reqId = useRef(0);
  const quoteRef = useRef(quote);
  const submittingRef = useRef(false);
  const pendingFocusKeyRef = useRef<number | null>(null);
  const mobileRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const desktopRowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());

  useEffect(() => {
    quoteRef.current = quote;
  }, [quote]);

  // 需先選有效終端客戶與有效料號才試算；尚未填寫數量時先以 1 試算單價，金額與合計僅計算有正整數數量的行
  const priceable = useMemo(
    () =>
      rows.flatMap((r) => {
        if (!customerById.has(r.customerId)) return [];
        const product = byModel.get(r.model.trim().toUpperCase());
        if (!product) return [];
        const parsedQty = parsePositiveInt(r.qty);
        const quoteQty = parsedQty ?? (r.qty.trim() === "" ? 1 : null);
        if (quoteQty === null) return [];
        return [
          {
            rowKey: r.key,
            productId: product.id,
            customerId: r.customerId,
            qty: quoteQty,
          },
        ];
      }),
    [rows, byModel, customerById],
  );

  const sig = JSON.stringify(
    priceable.map((x) => [x.rowKey, x.productId, x.customerId, x.qty]),
  );

  useEffect(() => {
    const id = ++reqId.current;
    if (priceable.length === 0) {
      setPriced({});
      setQuoteErr(null);
      setQuoting(false);
      return;
    }

    let active = true;
    const snapshot = priceable;
    setQuoteErr(null);
    setQuoting(true);

    const timer = setTimeout(async () => {
      try {
        const res = await quoteRef.current({
          lines: snapshot.map((x) => ({
            customerId: x.customerId,
            productId: x.productId,
            qty: x.qty,
          })),
        });
        if (!active || id !== reqId.current) return;
        setQuoting(false);
        if (!res.ok) {
          setQuoteErr(res.error);
          setPriced({});
          return;
        }
        const mismatch =
          !Array.isArray(res.lines) ||
          res.lines.length !== snapshot.length ||
          snapshot.some((x, i) => {
            const line = res.lines[i];
            return (
              !line ||
              line.productId !== x.productId ||
              (line.customerId ?? "") !== x.customerId ||
              line.qty !== x.qty
            );
          });
        if (mismatch) {
          setQuoteErr("試算結果不一致，請重新試算");
          return;
        }
        setQuoteErr(null);
        const next: Record<number, PricedEntry> = {};
        snapshot.forEach((x, i) => {
          const line = res.lines[i];
          if (line) {
            next[x.rowKey] = {
              quoted: line,
              productId: x.productId,
              customerId: x.customerId,
              qty: x.qty,
            };
          }
        });
        setPriced(next);
      } catch {
        if (!active || id !== reqId.current) return;
        setQuoting(false);
        setQuoteErr("價格試算失敗，請稍後再試");
        setPriced({});
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, quoteRetryNonce]);

  const getVisibleRowElement = useCallback((key: number): HTMLElement | null => {
    const desktopEl = desktopRowRefs.current.get(key) ?? null;
    const mobileEl = mobileRowRefs.current.get(key) ?? null;
    if (desktopEl && desktopEl.getClientRects().length > 0) return desktopEl;
    if (mobileEl && mobileEl.getClientRects().length > 0) return mobileEl;
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia("(min-width: 1024px)").matches
        ? (desktopEl ?? mobileEl)
        : (mobileEl ?? desktopEl);
    }
    return desktopEl ?? mobileEl;
  }, []);

  const focusRow = useCallback(
    (key: number, field: RowField = "customer", doFocus = true) => {
      const rowEl = getVisibleRowElement(key);
      if (!rowEl) return;
      if (typeof rowEl.scrollIntoView === "function") {
        rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      const selector =
        field === "customer"
          ? '[data-testid="row-customer"] input[role="combobox"]'
          : field === "part"
            ? '[data-testid="row-part"] input[role="combobox"]'
            : '[data-testid="row-qty"]';
      if (!doFocus) return;
      const target = rowEl.querySelector<HTMLElement>(selector);
      target?.focus();
    },
    [getVisibleRowElement],
  );

  useEffect(() => {
    const targetKey = pendingFocusKeyRef.current;
    if (targetKey === null) return;
    pendingFocusKeyRef.current = null;
    // 新增／複製後只捲到新行，不自動 focus：避免下拉自動展開蓋住下一欄（手機上點到下拉選項會誤選客戶）
    focusRow(targetKey, "customer", false);
  }, [rows, focusRow]);

  const nonEmptyCount = useMemo(
    () => rows.reduce((acc, r) => acc + (isRowEmpty(r) ? 0 : 1), 0),
    [rows],
  );

  // 偵測相同「終端客戶 + IC 料號」的重複行（指向首次出現的 1-based 行號）
  const duplicateOfRowByKey = useMemo(() => {
    const firstSeen = new Map<string, number>();
    const dups = new Map<number, number>();
    rows.forEach((r, idx) => {
      const product = byModel.get(r.model.trim().toUpperCase());
      if (!product || !customerById.has(r.customerId)) return;
      const pairKey = `${r.customerId}::${product.id}`;
      const firstRowNum = firstSeen.get(pairKey);
      if (firstRowNum !== undefined) {
        dups.set(r.key, firstRowNum);
      } else {
        firstSeen.set(pairKey, idx + 1);
      }
    });
    return dups;
  }, [rows, byModel, customerById]);

  // 依終端客戶小計（依首次出現順序）與訂單合計：僅計算已選擇終端客戶且填有正整數數量的行
  const {
    customerSubtotals,
    unassignedWithQty,
    orderTotal,
    totalLinesWithQty,
    totalQty,
    orderUnpricedCount,
  } = useMemo(() => {
    const groups = new Map<string, CustomerSubtotal>();
    let unassignedLines = 0;
    let unassignedQty = 0;
    let grandTotal = 0;
    let grandHasPriced = false;
    let allLinesWithQty = 0;
    let allQty = 0;
    let unpricedTotalLines = 0;

    for (const r of rows) {
      const parsedQty = parsePositiveInt(r.qty);
      if (parsedQty === null) continue;

      const customer = customerById.get(r.customerId);
      if (!customer) {
        unassignedLines += 1;
        unassignedQty += parsedQty;
        continue;
      }

      allLinesWithQty += 1;
      allQty += parsedQty;

      const product = byModel.get(r.model.trim().toUpperCase());
      const entry: PricedEntry | undefined = priced[r.key];
      const lineTotal =
        entry &&
        product &&
        entry.productId === product.id &&
        entry.customerId === customer.id &&
        entry.qty === parsedQty
          ? entry.quoted.lineTotal
          : null;

      if (lineTotal !== null) {
        grandTotal = roundMoney(grandTotal + lineTotal);
        grandHasPriced = true;
      } else {
        unpricedTotalLines += 1;
      }

      const existing = groups.get(customer.id);
      if (existing) {
        existing.lineCount += 1;
        existing.totalQty += parsedQty;
        if (lineTotal !== null) {
          existing.subtotal = roundMoney(existing.subtotal + lineTotal);
          existing.hasPriced = true;
        } else {
          existing.unpricedCount += 1;
        }
      } else {
        groups.set(customer.id, {
          customerId: customer.id,
          label: formatCustomerLabel(customer),
          lineCount: 1,
          totalQty: parsedQty,
          subtotal: lineTotal ?? 0,
          hasPriced: lineTotal !== null,
          unpricedCount: lineTotal === null ? 1 : 0,
        });
      }
    }

    return {
      customerSubtotals: Array.from(groups.values()),
      unassignedWithQty: { lineCount: unassignedLines, totalQty: unassignedQty },
      orderTotal: grandHasPriced ? grandTotal : null,
      totalLinesWithQty: allLinesWithQty,
      totalQty: allQty,
      orderUnpricedCount: unpricedTotalLines,
    };
  }, [rows, priced, byModel, customerById]);

  const hasUnquotedValidRow = useMemo(
    () =>
      rows.some((r) => {
        if (!customerById.has(r.customerId)) return false;
        const product = byModel.get(r.model.trim().toUpperCase());
        if (!product) return false;
        const parsedQty = parsePositiveInt(r.qty);
        if (parsedQty === null) return false;
        const entry = priced[r.key];
        return !(
          entry &&
          entry.productId === product.id &&
          entry.customerId === r.customerId &&
          entry.qty === parsedQty
        );
      }),
    [rows, priced, byModel, customerById],
  );

  function getRowErrors(r: Row): RowErrors {
    const errors: RowErrors = {};
    if (!r.customerId || !customerById.has(r.customerId)) {
      const unmatched = r.unmatchedCustomerName?.trim();
      errors.customer = unmatched
        ? `無法辨識客戶「${unmatched}」，請從清單選擇`
        : "請選擇終端客戶";
    }
    const trimmedModel = r.model.trim();
    if (!trimmedModel || !byModel.has(trimmedModel.toUpperCase())) {
      errors.part = trimmedModel
        ? `請選擇清單中的 IC 料號（無法辨識「${trimmedModel}」）`
        : "請選擇清單中的 IC 料號";
    }
    const qtyErr = getQtyError(r.qty);
    if (qtyErr) {
      errors.qty = qtyErr;
    }
    return errors;
  }

  function markFieldTouched(key: number, field: RowField) {
    setTouchedFields((prev) => {
      if (prev[key]?.[field]) return prev;
      return {
        ...prev,
        [key]: {
          ...prev[key],
          [field]: true,
        },
      };
    });
  }

  function updateRow(key: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setShowEmptyErrors(false);
    setSubmitErr(null);
  }

  function addRow() {
    if (rows.length >= MAX_ROWS) return;
    const nextKey = ++seq.current;
    pendingFocusKeyRef.current = nextKey;
    setShowEmptyErrors(false);
    setRows((rs) => {
      if (rs.length >= MAX_ROWS) return rs;
      return [...rs, { key: nextKey, customerId: "", model: "", qty: "" }];
    });
  }

  function copyRow(key: number) {
    if (rows.length >= MAX_ROWS) return;
    if (!rows.some((r) => r.key === key)) return;
    const nextKey = ++seq.current;
    pendingFocusKeyRef.current = nextKey;
    setShowEmptyErrors(false);
    setRows((rs) => {
      if (rs.length >= MAX_ROWS) return rs;
      const idx = rs.findIndex((r) => r.key === key);
      if (idx === -1) return rs;
      const src = rs[idx];
      if (!src) return rs;
      const copied: Row = {
        key: nextKey,
        customerId: src.customerId,
        model: src.model,
        qty: "",
      };
      return [...rs.slice(0, idx + 1), copied, ...rs.slice(idx + 1)];
    });
  }

  function deleteRow(key: number) {
    if (rows.length <= 1) return;
    setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs));
    setTouchedFields((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setPriced((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setSubmitErr(null);
  }

  function matchCustomerByName(name: string): Customer | null {
    const k = name.normalize("NFKC").trim().toLowerCase();
    if (!k) return null;
    const hits = customers.filter((c) =>
      [c.name, c.nameZh].some((n) => n && n.normalize("NFKC").trim().toLowerCase() === k),
    );
    return hits.length === 1 ? hits[0] : null;
  }

  function onSubmit() {
    if (submittingRef.current || submitLocked) return;
    if (quoting || quoteErr || hasUnquotedValidRow) return;
    setSubmitErr(null);

    const nonEmptyRows = rows.filter((r) => !isRowEmpty(r));
    if (nonEmptyRows.length === 0) {
      setShowEmptyErrors(true);
      setSubmitErr("請至少填寫一行完整的訂單明細（終端客戶、IC 料號與正整數數量）");
      if (rows[0]) {
        focusRow(rows[0].key, "customer");
      }
      return;
    }

    setShowEmptyErrors(false);

    const validLines: Array<{ customerId: string; productId: string; qty: number }> = [];
    let firstInvalid: { key: number; field: RowField } | null = null;

    for (const r of nonEmptyRows) {
      const product = byModel.get(r.model.trim().toUpperCase());
      const qty = parsePositiveInt(r.qty);
      const validCust = customerById.has(r.customerId);
      if (!validCust || !product || qty === null) {
        if (!firstInvalid) {
          const field: RowField = !validCust ? "customer" : !product ? "part" : "qty";
          firstInvalid = { key: r.key, field };
        }
      } else {
        validLines.push({
          customerId: r.customerId,
          productId: product.id,
          qty,
        });
      }
    }

    if (firstInvalid || validLines.length === 0) {
      setTouchedFields((prev) => {
        const next = { ...prev };
        for (const r of nonEmptyRows) {
          next[r.key] = { customer: true, part: true, qty: true };
        }
        return next;
      });
      setSubmitErr("請確認每一行都已選擇終端客戶、清單中的 IC 料號，並填入正整數數量");
      if (firstInvalid) {
        focusRow(firstInvalid.key, firstInvalid.field);
      }
      return;
    }

    submittingRef.current = true;
    setSubmitLocked(true);

    start(async () => {
      try {
        const res = await submit({
          note: note || undefined,
          lines: validLines,
        });
        if (!res.ok) {
          submittingRef.current = false;
          setSubmitLocked(false);
          setSubmitErr(res.error);
          return;
        }
        router.push(res.id ? `${base}/orders/${res.id}` : `${base}/orders`);
      } catch {
        submittingRef.current = false;
        setSubmitLocked(false);
        setSubmitErr("送出訂單失敗，請稍後再試");
      }
    });
  }

  function getRowDisplayPrice(r: Row) {
    const product = byModel.get(r.model.trim().toUpperCase());
    const validCustomerId = customerById.has(r.customerId) ? r.customerId : "";
    const parsedQty = parsePositiveInt(r.qty);
    const expectedQty = parsedQty ?? (r.qty.trim() === "" ? 1 : null);
    const isRowPriceable = Boolean(product && validCustomerId && expectedQty !== null);
    const entry: PricedEntry | undefined = priced[r.key];
    const matchedEntry =
      entry &&
      product &&
      validCustomerId &&
      expectedQty !== null &&
      entry.productId === product.id &&
      entry.customerId === validCustomerId &&
      entry.qty === expectedQty
        ? entry
        : null;

    return {
      matchedProduct: product,
      unitPriceText: matchedEntry
        ? formatAsp(matchedEntry.quoted.unitPrice)
        : isRowPriceable && quoting
          ? "試算中…"
          : "—",
      amountText:
        matchedEntry && parsedQty !== null
          ? formatCurrency(matchedEntry.quoted.lineTotal)
          : isRowPriceable && parsedQty !== null && quoting
            ? "試算中…"
            : "—",
    };
  }

  function getVisibleRowErrors(r: Row): RowErrors {
    const allErrors = getRowErrors(r);
    if (isRowEmpty(r)) {
      return showEmptyErrors && nonEmptyCount === 0 ? allErrors : {};
    }
    const tf = touchedFields[r.key];
    if (!tf) return {};
    return {
      customer: tf.customer ? allErrors.customer : undefined,
      part: tf.part ? allErrors.part : undefined,
      qty: tf.qty ? allErrors.qty : undefined,
    };
  }

  const submitBlockReason = quoting
    ? "價格試算中，請稍候再送出"
    : quoteErr
      ? "價格試算失敗，請先重新試算後再送出"
      : hasUnquotedValidRow
        ? "尚有明細待取得報價，請稍候"
        : null;
  const isSubmitting = pending || submitLocked;
  const submitDisabled = isSubmitting || Boolean(submitBlockReason);

  return (
    <div className="space-y-4">
      {customers.length === 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          目前沒有可選的終端客戶。請先到「客戶報備」送出客戶，經原廠業務核准後才能下單。
        </p>
      )}

      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
        <p className="font-medium text-slate-800">
          一張訂單可同時下給多個終端客戶、多個 IC 料號：每一行各自選客戶與料號。
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          僅可選已報備並核准的終端客戶；單價由系統依各行客戶與料號自動帶出且為唯讀。
        </p>
      </div>

      {/* Excel 貼上／上傳 */}
      <div>
        <button
          type="button"
          className="btn-ghost btn-sm min-h-[40px] lg:min-h-0"
          aria-expanded={pasteOpen}
          onClick={() => setPasteOpen((v) => !v)}
        >
          從 Excel 貼上多列 / 上傳清單
        </button>
        {pasteNote && (
          <p role="status" className="mt-1 text-xs text-slate-600">
            {pasteNote}
          </p>
        )}
        {pasteOpen && parseFileAction && (
          <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3">
            <BulkPasteDropzone
              columns={ORDER_PASTE_COLUMNS}
              hint="欄位：終端客戶、料號、數量（每列各自的終端客戶）。無法辨識的客戶或料號會標紅；客戶需為已報備核准的客戶。"
              parseFile={async (file) => {
                const fd = new FormData();
                fd.set("file", file);
                return parseFileAction(fd);
              }}
              validateRow={(r) => {
                const e: string[] = [];
                const rawModel = (r.model ?? "").trim();
                if (!rawModel) e.push("缺少料號");
                else if (!byModel.has(rawModel.toUpperCase())) e.push("無法辨識的料號");
                const qtyErr = getQtyError(r.qty ?? "");
                if (qtyErr) e.push(qtyErr);
                const name = (r.customer ?? "").trim();
                if (!name) e.push("缺少終端客戶");
                else if (!matchCustomerByName(name)) e.push("無法辨識的客戶（需為已核准的報備客戶）");
                return e;
              }}
              confirmLabel="帶入下單表格"
              onConfirm={(recs) => {
                const truncated = recs.length > MAX_ROWS;
                const limited = truncated ? recs.slice(0, MAX_ROWS) : recs;
                const next: Row[] = limited.map((r) => {
                  const rawModel = (r.model ?? "").trim();
                  const matchedProd = byModel.get(rawModel.toUpperCase());
                  const rawCustomer = (r.customer ?? "").trim();
                  const matchedCust = rawCustomer ? matchCustomerByName(rawCustomer) : null;
                  return {
                    key: ++seq.current,
                    customerId: matchedCust?.id ?? "",
                    unmatchedCustomerName: rawCustomer && !matchedCust ? rawCustomer : undefined,
                    model: matchedProd ? matchedProd.model : rawModel,
                    qty: stripQtyCommas(r.qty ?? "").trim(),
                  };
                });
                if (next.length > 0) {
                  setRows(next);
                  const nextTouched: Record<number, TouchedFields> = {};
                  for (const x of next) {
                    nextTouched[x.key] = { customer: true, part: true, qty: true };
                  }
                  setTouchedFields(nextTouched);
                  setShowEmptyErrors(false);
                  setSubmitErr(null);
                  setPasteNote(
                    truncated
                      ? `單筆訂單最多 ${MAX_ROWS} 行，已截斷（已帶入前 ${next.length} 行），請確認每行的終端客戶與料號。`
                      : `已帶入 ${next.length} 行，請確認每行的終端客戶與料號。`,
                  );
                } else {
                  setPasteNote(null);
                }
                setPasteOpen(false);
              }}
            />
          </div>
        )}
      </div>

      {/* 手機／平板版（< lg）：每行卡片式堆疊 */}
      <div className="space-y-3 lg:hidden">
        {rows.map((r, idx) => {
          const prevRow = idx > 0 ? rows[idx - 1] : undefined;
          const prevCustomer = prevRow ? customerById.get(prevRow.customerId) : undefined;
          const { matchedProduct, unitPriceText, amountText } = getRowDisplayPrice(r);
          const rowErr = getVisibleRowErrors(r);
          const dupOf = duplicateOfRowByKey.get(r.key);
          const custLabelId = `cust_label_mobile_${r.key}`;
          const partLabelId = `part_label_mobile_${r.key}`;
          const qtyInputId = `qty_mobile_${r.key}`;

          return (
            <div
              key={r.key}
              ref={(el) => {
                if (el) mobileRowRefs.current.set(r.key, el);
                else mobileRowRefs.current.delete(r.key);
              }}
              data-testid="order-row"
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="text-sm font-semibold text-slate-700">第 {idx + 1} 行</span>
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    data-testid="row-copy"
                    className="min-h-[40px] rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={rows.length >= MAX_ROWS}
                    aria-label={`複製第 ${idx + 1} 行`}
                    onClick={() => copyRow(r.key)}
                  >
                    複製此行
                  </button>
                  <button
                    type="button"
                    data-testid="row-delete"
                    className="min-h-[40px] rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={rows.length <= 1}
                    aria-label={`刪除第 ${idx + 1} 行`}
                    onClick={() => deleteRow(r.key)}
                  >
                    刪除
                  </button>
                </div>
              </div>

              <div>
                <span id={custLabelId} className="label">
                  終端客戶
                </span>
                <div
                  data-testid="row-customer"
                  role="group"
                  aria-labelledby={custLabelId}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      markFieldTouched(r.key, "customer");
                    }
                  }}
                >
                  <SearchSelect
                    name={`cust_mobile_${r.key}`}
                    value={r.customerId}
                    placeholder="搜尋已核准終端客戶"
                    inputClassName="min-h-[44px] text-base"
                    options={customerOptions}
                    onChange={(v) =>
                      updateRow(r.key, { customerId: v, unmatchedCustomerName: undefined })
                    }
                  />
                </div>
                {!r.customerId && prevCustomer && (
                  <button
                    type="button"
                    className="mt-1 inline-flex min-h-[40px] items-center text-left text-xs font-medium text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                    aria-label={`第 ${idx + 1} 行沿用上一行客戶 ${formatCustomerShortName(prevCustomer)}`}
                    onClick={() =>
                      updateRow(r.key, {
                        customerId: prevCustomer.id,
                        unmatchedCustomerName: undefined,
                      })
                    }
                  >
                    沿用上一行客戶（{formatCustomerShortName(prevCustomer)}）
                  </button>
                )}
                {rowErr.customer && (
                  <p className="mt-1 text-xs text-red-600">{rowErr.customer}</p>
                )}
              </div>

              <div>
                <span id={partLabelId} className="label">
                  IC 料號
                </span>
                <div
                  data-testid="row-part"
                  role="group"
                  aria-labelledby={partLabelId}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      markFieldTouched(r.key, "part");
                    }
                  }}
                >
                  <SearchSelect
                    name={`model_mobile_${r.key}`}
                    value={matchedProduct ? matchedProduct.model : ""}
                    placeholder="搜尋 IC 料號"
                    inputClassName="min-h-[44px] text-base"
                    options={productOptions}
                    onChange={(v) => updateRow(r.key, { model: v })}
                  />
                </div>
                {rowErr.part && <p className="mt-1 text-xs text-red-600">{rowErr.part}</p>}
              </div>

              {dupOf !== undefined && (
                <p
                  role="status"
                  className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800"
                >
                  與第 {dupOf} 行相同客戶與料號，請確認是否要合併
                </p>
              )}

              <div>
                <label className="label" htmlFor={qtyInputId}>
                  數量
                </label>
                <input
                  id={qtyInputId}
                  data-testid="row-qty"
                  className="input min-h-[44px] text-right text-base tabular-nums"
                  inputMode="numeric"
                  placeholder="請輸入正整數"
                  value={r.qty}
                  aria-label={`第 ${idx + 1} 行數量`}
                  aria-invalid={Boolean(rowErr.qty)}
                  onChange={(e) =>
                    updateRow(r.key, { qty: stripQtyCommas(e.target.value).slice(0, 11) })
                  }
                  onBlur={() => markFieldTouched(r.key, "qty")}
                />
                {rowErr.qty && <p className="mt-1 text-xs text-red-600">{rowErr.qty}</p>}
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
                <div>
                  <div className="text-[11px] text-slate-500">單價（US$，唯讀，自動帶出）</div>
                  <div
                    data-testid="row-unit-price"
                    className="mt-0.5 font-medium tabular-nums text-slate-800"
                  >
                    {unitPriceText}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500">金額（US$）</div>
                  <div
                    data-testid="row-amount"
                    className="mt-0.5 font-semibold tabular-nums text-slate-900"
                  >
                    {amountText}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 桌面版（>= lg）：表格排列 */}
      <div className="hidden overflow-visible rounded-xl border border-slate-200 bg-white lg:block">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th scope="col" className="th w-10 rounded-tl-xl text-center">
                #
              </th>
              <th scope="col" className="th w-72 min-w-[18rem]">
                終端客戶
              </th>
              <th scope="col" className="th min-w-[12rem]">
                IC 料號
              </th>
              <th scope="col" className="th w-28 text-right">
                數量
              </th>
              <th scope="col" className="th w-44 text-right">
                單價（US$，唯讀，自動帶出）
              </th>
              <th scope="col" className="th w-32 text-right">
                金額（US$）
              </th>
              <th scope="col" className="th w-36 rounded-tr-xl text-right">
                動作
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, idx) => {
              const prevRow = idx > 0 ? rows[idx - 1] : undefined;
              const prevCustomer = prevRow ? customerById.get(prevRow.customerId) : undefined;
              const { matchedProduct, unitPriceText, amountText } = getRowDisplayPrice(r);
              const rowErr = getVisibleRowErrors(r);
              const dupOf = duplicateOfRowByKey.get(r.key);

              return (
                <tr
                  key={r.key}
                  ref={(el) => {
                    if (el) desktopRowRefs.current.set(r.key, el);
                    else desktopRowRefs.current.delete(r.key);
                  }}
                  data-testid="order-row"
                  className="align-top hover:bg-slate-50/40"
                >
                  <td className="td pt-3 text-center text-xs font-medium tabular-nums text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="td w-72 min-w-[18rem]">
                    <div
                      data-testid="row-customer"
                      role="group"
                      aria-label={`第 ${idx + 1} 行終端客戶`}
                      onBlur={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          markFieldTouched(r.key, "customer");
                        }
                      }}
                    >
                      <SearchSelect
                        name={`cust_${r.key}`}
                        value={r.customerId}
                        placeholder="搜尋已核准終端客戶"
                        options={customerOptions}
                        onChange={(v) =>
                          updateRow(r.key, { customerId: v, unmatchedCustomerName: undefined })
                        }
                      />
                    </div>
                    {!r.customerId && prevCustomer && (
                      <button
                        type="button"
                        className="mt-1 inline-block text-left text-xs font-medium text-sky-700 underline decoration-sky-300 underline-offset-2 hover:text-sky-900"
                        aria-label={`第 ${idx + 1} 行沿用上一行客戶 ${formatCustomerShortName(prevCustomer)}`}
                        onClick={() =>
                          updateRow(r.key, {
                            customerId: prevCustomer.id,
                            unmatchedCustomerName: undefined,
                          })
                        }
                      >
                        沿用上一行客戶（{formatCustomerShortName(prevCustomer)}）
                      </button>
                    )}
                    {rowErr.customer && (
                      <p className="mt-1 text-xs text-red-600">{rowErr.customer}</p>
                    )}
                  </td>
                  <td className="td min-w-[12rem]">
                    <div
                      data-testid="row-part"
                      role="group"
                      aria-label={`第 ${idx + 1} 行 IC 料號`}
                      onBlur={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          markFieldTouched(r.key, "part");
                        }
                      }}
                    >
                      <SearchSelect
                        name={`model_${r.key}`}
                        value={matchedProduct ? matchedProduct.model : ""}
                        placeholder="搜尋 IC 料號"
                        options={productOptions}
                        onChange={(v) => updateRow(r.key, { model: v })}
                      />
                    </div>
                    {rowErr.part && <p className="mt-1 text-xs text-red-600">{rowErr.part}</p>}
                    {dupOf !== undefined && (
                      <p
                        role="status"
                        className="mt-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800"
                      >
                        與第 {dupOf} 行相同客戶與料號，請確認是否要合併
                      </p>
                    )}
                  </td>
                  <td className="td w-28">
                    <input
                      data-testid="row-qty"
                      className="input text-right tabular-nums"
                      inputMode="numeric"
                      placeholder="數量"
                      value={r.qty}
                      aria-label={`第 ${idx + 1} 行數量`}
                      aria-invalid={Boolean(rowErr.qty)}
                      onChange={(e) =>
                        updateRow(r.key, { qty: stripQtyCommas(e.target.value).slice(0, 11) })
                      }
                      onBlur={() => markFieldTouched(r.key, "qty")}
                    />
                    {rowErr.qty && (
                      <p className="mt-1 text-right text-xs text-red-600">{rowErr.qty}</p>
                    )}
                  </td>
                  <td className="td pt-3 text-right tabular-nums text-slate-700">
                    <span data-testid="row-unit-price">{unitPriceText}</span>
                  </td>
                  <td className="td pt-3 text-right font-medium tabular-nums text-slate-900">
                    <span data-testid="row-amount">{amountText}</span>
                  </td>
                  <td className="td pt-2 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        data-testid="row-copy"
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={rows.length >= MAX_ROWS}
                        aria-label={`複製第 ${idx + 1} 行`}
                        onClick={() => copyRow(r.key)}
                      >
                        複製此行
                      </button>
                      <button
                        type="button"
                        data-testid="row-delete"
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={rows.length <= 1}
                        aria-label={`刪除第 ${idx + 1} 行`}
                        onClick={() => deleteRow(r.key)}
                      >
                        刪除
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 表格下方：新增一行 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
          <button
            type="button"
            data-testid="add-row"
            className="btn-secondary min-h-[44px] w-full text-base lg:min-h-[38px] lg:w-auto lg:text-sm"
            disabled={rows.length >= MAX_ROWS}
            aria-label="新增一行"
            onClick={addRow}
          >
            ＋ 新增一行
          </button>
          {rows.length >= MAX_ROWS && (
            <span role="status" className="text-xs text-amber-700">
              單筆訂單最多 {MAX_ROWS} 行
            </span>
          )}
        </div>
        {quoting && (
          <span role="status" className="text-xs text-slate-500">
            價格試算中…
          </span>
        )}
      </div>

      {/* 依終端客戶小計 & 訂單合計 */}
      <section
        aria-label="訂單金額摘要"
        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800">依終端客戶小計</h3>
          <span className="text-xs text-slate-500">僅計入已選擇終端客戶並填寫數量的明細</span>
        </div>

        {customerSubtotals.length === 0 ? (
          <p className="text-xs text-slate-500">
            選擇終端客戶並填寫數量後，將依終端客戶自動彙整行數、總數量與小計金額。
          </p>
        ) : (
          <ul className="divide-y divide-slate-200/80 rounded-lg border border-slate-200 bg-white">
            {customerSubtotals.map((g) => (
              <li
                key={g.customerId}
                data-testid="customer-subtotal"
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-800">{g.label}</div>
                  <div className="text-xs text-slate-500">
                    {g.lineCount} 行 · 數量 {formatNumber(g.totalQty)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {g.unpricedCount > 0 && (
                    <span className="text-xs text-amber-700">
                      含 {g.unpricedCount} 行待試算
                    </span>
                  )}
                  <div className="font-semibold tabular-nums text-slate-900">
                    {g.hasPriced ? formatCurrency(g.subtotal) : "—"}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {unassignedWithQty.lineCount > 0 && (
          <p className="text-xs text-amber-700">
            另有 {unassignedWithQty.lineCount} 行尚未選擇終端客戶（數量{" "}
            {formatNumber(unassignedWithQty.totalQty)}），不計入訂單合計。
          </p>
        )}

        <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold text-slate-800">訂單合計</span>
            {totalLinesWithQty > 0 && (
              <span className="text-xs text-slate-500">
                共 {totalLinesWithQty} 行 · 總數量 {formatNumber(totalQty)}
              </span>
            )}
            {orderUnpricedCount > 0 && (
              <span className="text-xs text-amber-700">
                含 {orderUnpricedCount} 行待試算
              </span>
            )}
          </div>
          <span
            data-testid="order-total"
            className="text-lg font-bold tabular-nums text-slate-900"
          >
            {orderTotal === null ? "—" : formatCurrency(orderTotal)}
          </span>
        </div>
      </section>

      <p className="text-xs text-slate-500">
        單價由系統依各行終端客戶與進貨價自動計算，無法修改；實際金額以送出時重新計算為準。
      </p>

      <div>
        <label htmlFor="order-note" className="block text-sm text-slate-600">
          給原廠的備註（可空）
        </label>
        <textarea
          id="order-note"
          className="input mt-1 min-h-[80px] text-base lg:min-h-0 lg:text-sm"
          rows={2}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      {(quoteErr || submitErr) && (
        <div role="alert" className="space-y-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {quoteErr && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>{quoteErr}</p>
              <button
                type="button"
                className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={quoting}
                onClick={() => {
                  setQuoteErr(null);
                  setQuoteRetryNonce((n) => n + 1);
                }}
              >
                重新試算
              </button>
            </div>
          )}
          {submitErr && <p>{submitErr}</p>}
        </div>
      )}

      {/* 送出列：行動版固定於底部並顯示合計 */}
      <div className="sticky bottom-0 z-20 flex flex-col gap-2 border-t border-slate-200 bg-white/95 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:static lg:flex-row lg:items-center lg:justify-end lg:border-0 lg:bg-transparent lg:p-0">
        <div className="flex items-center justify-between text-sm lg:hidden">
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-600">訂單合計</span>
            {quoting && (
              <span role="status" className="text-xs text-slate-500">
                試算中…
              </span>
            )}
          </div>
          <span className="text-lg font-bold tabular-nums text-slate-900">
            {orderTotal === null ? "—" : formatCurrency(orderTotal)}
          </span>
        </div>
        {submitBlockReason && !isSubmitting && (
          <p role="status" className="text-xs text-amber-700 lg:mr-2">
            {submitBlockReason}
          </p>
        )}
        <button
          type="button"
          className="btn-primary min-h-[44px] w-full text-base disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-[40px] lg:w-auto lg:px-6 lg:text-sm"
          disabled={submitDisabled}
          onClick={onSubmit}
        >
          {isSubmitting ? "送出中…" : "送出訂單"}
        </button>
      </div>
    </div>
  );
}
