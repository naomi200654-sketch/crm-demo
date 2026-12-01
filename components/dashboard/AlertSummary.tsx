"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown } from "lucide-react";
import clsx from "clsx";

export type AlertItem = { href: string; title: string; detail?: string; tone?: "amber" | "red" };

/** 單行摘要，可展開查看細節，避免一進總覽就被告警佔滿畫面 */
export default function AlertSummary({ items }: { items: AlertItem[] }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <button type="button" className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-slate-700" onClick={() => setOpen((v) => !v)}>
        <AlertTriangle size={16} className="shrink-0 text-amber-600" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{items.length} 則待處理提醒</span>
          <span className="ml-2 text-slate-500">{items.map((i) => i.title).join("、")}</span>
        </span>
        <ChevronDown size={16} className={clsx("shrink-0 text-slate-400 transition", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="border-t border-slate-100 px-2 py-2">
          {items.map((i) => (
            <li key={i.href + i.title}>
              <Link href={i.href} className={clsx("block rounded-lg px-3 py-2 text-sm hover:bg-slate-50", i.tone === "red" ? "text-red-700" : "text-amber-800")}>
                <span className="font-medium">{i.title}</span>
                {i.detail && <span className="ml-2 text-xs text-slate-500">{i.detail}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
