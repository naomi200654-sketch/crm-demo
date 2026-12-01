"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Building2, Target, Network, TrendingUp, FileText, ShieldCheck,
  ListTodo, Cpu, Receipt, Flag, BarChart3, Users, GitBranch, X, ClipboardCheck, FolderOpen, Truck, Upload, ShoppingCart, BadgeDollarSign, ServerCog, Database, type LucideIcon,
} from "lucide-react";
import clsx from "clsx";
import { APP_NAME, APP_TAGLINE } from "@/lib/constants";
import { NAV_GROUPS, type NavItem } from "./nav";

const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard, Building2, Target, Network, TrendingUp, FileText, ShieldCheck,
  ListTodo, Cpu, Receipt, Flag, BarChart3, Users, GitBranch, ClipboardCheck, FolderOpen, Truck, Upload, ShoppingCart, BadgeDollarSign, ServerCog, Database,
};

function visible(item: NavItem, flags: { isAdmin: boolean; isHead: boolean; seesAll: boolean }) {
  if (item.adminOnly && !flags.isAdmin) return false;
  if (item.headOnly && !flags.isHead) return false;
  if (item.seesAllOnly && !flags.seesAll) return false;
  return true;
}

function Item({ item, onNavigate, muted }: { item: NavItem; onNavigate: () => void; muted?: boolean }) {
  const pathname = usePathname();
  const hrefPath = item.href.split("#")[0];
  const active = pathname === hrefPath || pathname.startsWith(hrefPath + "/");
  const Icon = ICONS[item.icon] ?? LayoutDashboard;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      data-tour={`nav-${item.href}`}
      className={clsx(
        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition",
        active ? "bg-brand-600 font-medium text-white shadow-[inset_3px_0_0_#F7981C]" : muted ? "text-slate-400 hover:bg-brand-800 hover:text-white" : "text-slate-300 hover:bg-brand-800 hover:text-white",
      )}
    >
      <Icon size={17} />
      {item.label}
    </Link>
  );
}

export default function Sidebar({ isAdmin, isHead, seesAll, open, onClose }: {
  isAdmin: boolean; isHead: boolean; seesAll: boolean; open: boolean; onClose: () => void;
}) {
  const flags = { isAdmin, isHead, seesAll };
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => visible(i, flags)) })).filter((g) => g.items.length > 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        aria-label="主導覽選單"
        className={clsx(
          "fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-brand-900 transition-[transform,visibility] lg:static lg:translate-x-0",
          open ? "translate-x-0" : "invisible -translate-x-full lg:visible",
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-brand-800 px-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <span className="h-2 w-2 shrink-0 rounded-full bg-cm-sun" aria-hidden="true" />
              <span>{APP_NAME}</span>
            </div>
            <div className="text-[10px] text-slate-400">{APP_TAGLINE}</div>
          </div>
          <button type="button" className="p-1 text-slate-400 hover:text-white lg:hidden" onClick={onClose} aria-label="關閉選單"><X size={18} /></button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {groups.map((g, gi) => (
            <div key={g.id} className={clsx(gi > 0 && "mt-3")}>
              <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-slate-400">{g.label}</div>
              {g.items.map((i) => <Item key={i.href} item={i} onNavigate={onClose} muted={g.muted} />)}
            </div>
          ))}
          <div className="mt-3 border-t border-brand-800 pt-2 lg:hidden">
            <Link href="/account/security" onClick={onClose} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-brand-800 hover:text-white">
              <ShieldCheck size={17} />
              帳號安全設定
            </Link>
          </div>
        </nav>
        <div className="border-t border-brand-800 p-3 text-[11px] leading-snug text-amber-300/80">
          名稱標「（範例）」者為虛構示範資料；其餘為匯入的真實資料（機密）
        </div>
      </aside>
    </>
  );
}
