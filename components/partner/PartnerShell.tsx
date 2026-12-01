"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import clsx from "clsx";
import IdleGuard from "@/components/auth/IdleGuard";
import { PartnerXiaohua } from "@/components/guide/AppXiaohua";

const NAV = [
  ["", "總覽"], ["/registrations", "客戶報備"], ["/opening", "期初庫存"], ["/pos", "POS 回填"], ["/orders", "下單"],
  ["/inventory", "庫存查詢"], ["/documents", "文件／報告專區"], ["/security", "帳號安全"],
] as const;

/** 代理商入口專用版面：與內部版面完全分開（獨立側邊欄、品牌色） */
export default function PartnerShell({ code, name, accent, logo, userName, userKey, mustChange, logout, idleLogout, idle, children }: {
  idle?: { warnMs: number; outMs: number };
  code: string; name: string; accent: string; logo: string | null; userName: string; userKey: string; mustChange?: boolean;
  logout: () => Promise<void>; idleLogout: () => Promise<void>; children: React.ReactNode;
}) {
  const path = usePathname();
  const base = `/partner/${code}`;
  const navItems = mustChange ? NAV.filter(([p]) => p === "/security") : NAV;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside
        aria-label="代理商導覽選單"
        className={clsx(
          "fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col bg-slate-900 text-slate-200 transition-[transform,visibility] lg:static lg:w-56 lg:translate-x-0",
          open ? "translate-x-0" : "invisible -translate-x-full lg:visible",
        )}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-4" style={{ borderBottom: `3px solid ${accent}` }}>
          <div className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" className="h-8 w-8 shrink-0 rounded bg-white object-contain p-0.5" />}
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">{name}</div>
              <div className="text-[10px] text-slate-400">代理商入口</div>
            </div>
          </div>
          <button
            type="button"
            className="p-1 text-slate-400 hover:text-white lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="關閉選單"
          >
            <X size={18} />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2">
          {navItems.map(([p, label]) => {
            const href = base + p;
            const active = p === "" ? path === base : path.startsWith(href);
            return (
              <Link
                key={p}
                href={href}
                onClick={() => setOpen(false)}
                data-tour={`pnav-${p || "home"}`}
                className={clsx(
                  "block whitespace-nowrap rounded-lg px-3 py-2 text-sm transition",
                  active ? "font-medium text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white",
                )}
                style={active ? { backgroundColor: accent } : undefined}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 text-sm lg:justify-end lg:px-4">
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <button
              type="button"
              className="btn-ghost !p-2"
              onClick={() => setOpen(true)}
              aria-label="開啟選單"
              aria-expanded={open}
              data-tour="menu"
            >
              <Menu size={18} />
            </button>
            <span className="truncate font-semibold text-slate-800">{name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2 lg:gap-3">
            <span className="max-w-[8rem] truncate text-slate-600 sm:max-w-none">{userName}</span>
            <form action={logout}><button className="btn-secondary !px-2.5 sm:!px-3">登出</button></form>
          </div>
        </header>
        <IdleGuard pingUrl={`${base}/api/ping`} logout={idleLogout} warnMs={idle?.warnMs} outMs={idle?.outMs} />
        <main className="flex-1 bg-slate-50 p-3 pb-20 lg:p-6 lg:pb-20">{children}</main>
      </div>
      <PartnerXiaohua code={code} userKey={userKey} autoStart={!mustChange} />
    </div>
  );
}
