import Link from "next/link";
import { PAGE_SIZE, withParams, type SP } from "@/lib/query";

/** GET 表單篩選列（伺服器端渲染；送出時重設頁碼） */
export function FilterBar({ children, reset, extraHidden }: { children: React.ReactNode; reset: string; extraHidden?: Record<string, string> }) {
  return (
    <form method="get" className="card mb-4 flex flex-wrap items-end gap-2.5 p-3 sm:gap-3">
      {extraHidden && Object.entries(extraHidden).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
      {children}
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <button className="btn-primary flex-1 sm:flex-none" type="submit">套用</button>
        <Link href={reset} className="btn-ghost flex-1 sm:flex-none">清除</Link>
      </div>
    </form>
  );
}
export function FilterSelect({ name, label, value, options, all = "全部" }: {
  name: string; label: string; value: string; options: { value: string; label: string }[]; all?: string;
}) {
  return (
    <div className="min-w-[8rem] flex-1 sm:flex-none">
      <label className="label">{label}</label>
      <select name={name} defaultValue={value} className="input">
        <option value="">{all}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}
export function FilterSearch({ value, placeholder = "搜尋…" }: { value: string; placeholder?: string }) {
  return (
    <div className="w-full sm:w-auto sm:min-w-[14rem] sm:flex-1">
      <label className="label">搜尋</label>
      <input name="q" defaultValue={value} className="input" placeholder={placeholder} />
    </div>
  );
}
export function Pagination({ base, sp, page, total }: { base: string; sp: SP; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
      <span>共 {total} 筆・第 {page} / {pages} 頁</span>
      <div className="flex gap-2">
        {page > 1 ? <Link className="btn-secondary" href={withParams(base, sp, { page: String(page - 1) })}>上一頁</Link> : <span className="btn-secondary opacity-40">上一頁</span>}
        {page < pages ? <Link className="btn-secondary" href={withParams(base, sp, { page: String(page + 1) })}>下一頁</Link> : <span className="btn-secondary opacity-40">下一頁</span>}
      </div>
    </div>
  );
}
