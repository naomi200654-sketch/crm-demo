"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import clsx from "clsx";

export type SearchSelectOption = {
  value: string;
  label: string;
  sublabel?: string;
  searchText?: string;
};

/**
 * 可打字搜尋的下拉選單。以隱藏欄位把選取值交給既有的 FormData / Server Action。
 * 支援鍵盤上下鍵、Enter、Esc、清除。
 */
export function SearchSelect({
  name,
  value: valueProp,
  defaultValue = "",
  onChange,
  options,
  placeholder = "請選擇或輸入關鍵字搜尋",
  required,
  allowClear = true,
  disabled,
  allowEmpty,
  emptyLabel = "（不指定）",
  inputClassName,
}: {
  name: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: SearchSelectOption[];
  placeholder?: string;
  required?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  inputClassName?: string;
}) {
  const reactId = useId();
  const listId = `${reactId}-list`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState(defaultValue);
  const isControlled = valueProp !== undefined;
  const value = isControlled ? valueProp : inner;
  const setValue = (v: string) => {
    if (!isControlled) setInner(v);
    onChange?.(v);
  };
  const selected = options.find((o) => o.value === value);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; flip?: boolean } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => {
      if (!q) return true;
      const hay = `${o.label} ${o.sublabel ?? ""} ${o.searchText ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);
  const shown = filtered.slice(0, 80);
  const more = filtered.length - shown.length;
  const items = allowEmpty ? [{ value: "", label: emptyLabel } satisfies SearchSelectOption, ...shown] : shown;

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  useEffect(() => {
    if (!open) return;
    const update = () => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const spaceBelow = window.innerHeight - r.bottom;
      const top = spaceBelow < 260 && r.top > 260 ? r.top - 4 : r.bottom;
      setPos({ top, left: r.left, width: r.width, flip: spaceBelow < 260 && r.top > 260 });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, query]);

  useEffect(() => {
    if (open) {
      const idx = items.findIndex((o) => o.value === value);
      setActive(idx >= 0 ? idx : 0);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function pick(v: string) {
    setValue(v);
    setQuery("");
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(items.length - 1, i + 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (open && items[active]) pick(items[active].value);
      else setOpen(true);
    }
  }

  const textValue = open ? query : (selected?.label ?? "");

  return (
    <div ref={wrapRef} className="relative">
      <input type="hidden" name={name} value={value} />
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          className={clsx("input pr-16", inputClassName)}
          placeholder={placeholder}
          disabled={disabled}
          required={required && !value}
          value={textValue}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => { setQuery(""); setOpen(true); }}
          onKeyDown={onKey}
          autoComplete="off"
        />
        {allowClear && value && !disabled && (
          <button
            type="button"
            className="absolute right-8 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            aria-label="清除"
            onClick={() => { setValue(""); setQuery(""); inputRef.current?.focus(); setOpen(true); }}
          >✕</button>
        )}
        <button
          type="button"
          tabIndex={-1}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
          aria-label="開啟選單"
          onClick={() => { setOpen((o) => !o); if (!open) inputRef.current?.focus(); }}
        >▾</button>
      </div>
      {open && !disabled && pos && (
        <ul
          id={listId}
          role="listbox"
          className="fixed z-[80] max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
          style={{ top: pos.top, left: pos.left, width: Math.max(pos.width, 160), transform: pos.flip ? "translateY(-100%)" : undefined }}
        >
          {items.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">沒有符合的項目，請換個關鍵字</li>}
          {items.map((o, i) => (
            <li
              key={o.value || "__empty"}
              role="option"
              aria-selected={o.value === value}
              className={clsx("cursor-pointer px-3 py-1.5 text-sm", i === active ? "bg-brand-50 text-brand-800" : "hover:bg-slate-50", o.value === value && "font-medium")}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => { e.preventDefault(); pick(o.value); }}
            >
              <div>{o.label}</div>
              {"sublabel" in o && o.sublabel ? <div className="text-xs text-slate-500">{o.sublabel}</div> : null}
            </li>
          ))}
          {more > 0 && <li className="px-3 py-1 text-xs text-slate-400">還有 {more} 筆，請繼續輸入以縮小範圍</li>}
        </ul>
      )}
    </div>
  );
}
