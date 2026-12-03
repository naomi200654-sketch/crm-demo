"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bell, Inbox, LogOut, Menu, Search } from "lucide-react";
import clsx from "clsx";
import Sidebar from "./Sidebar";
import { setRegionFilter } from "@/app/actions/region";
import { logoutAction } from "@/app/login/actions";
import { idleLogout } from "@/app/account/actions";
import IdleGuard from "@/components/auth/IdleGuard";
import { REGION_LABEL, ROLE_LABEL } from "@/lib/constants";
import { InternalXiaohua } from "@/components/guide/AppXiaohua";

type U = { id: string; name: string; role: string; region: string; isDivisionHead: boolean; mfaEnabled: boolean };

export default function Shell({ user, regionFilter, overdue = 0, unread = 0, idle, children }: { user: U; regionFilter: string; overdue?: number; unread?: number; idle?: { warnMs: number; outMs: number }; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const isAdmin = user.role === "ADMIN";
  const isHead = isAdmin || (user.role === "MANAGER" && user.isDivisionHead);
  const seesAll = isAdmin || user.role === "MANAGER";

  function changeRegion(v: string) {
    start(async () => {
      await setRegionFilter(v);
      router.refresh();
    });
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar isAdmin={isAdmin} isHead={isHead} seesAll={seesAll} open={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-slate-200 bg-white px-2.5 sm:gap-3 md:px-4">
          <button
            type="button"
            className="btn-ghost !p-2 lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="開啟選單"
            aria-expanded={open}
            data-tour="menu"
          >
            <Menu size={18} />
          </button>
          <Link href="/search" className="btn-ghost !p-2 sm:hidden" aria-label="全域搜尋" title="全域搜尋">
            <Search size={17} />
          </Link>
          <form action="/search" className="relative hidden min-w-0 max-w-md flex-1 sm:block">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input name="q" className="input min-w-0 pl-9" placeholder="全域搜尋：料號、代理商、客戶、商機…" />
          </form>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
            <Link href="/notifications" className="btn-ghost relative !p-2" title={unread > 0 ? `${unread} 則未讀通知` : "通知"} aria-label="通知">
              <Inbox size={17} />
              {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
            </Link>
            <Link href="/visits?view=overdue" className="btn-ghost relative !p-2" title={overdue > 0 ? `${overdue} 項逾期待辦` : "沒有逾期待辦"} aria-label="逾期待辦">
              <Bell size={17} />
              {overdue > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{overdue > 99 ? "99+" : overdue}</span>}
            </Link>
            <div className={clsx("inline-flex shrink-0 rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs", pending && "opacity-60")} role="group" aria-label="區域篩選">
              {(["ALL", "TW", "CN"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => changeRegion(r)}
                  className={clsx("whitespace-nowrap rounded-md px-2 py-1 font-medium md:px-2.5", regionFilter === r ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-800")}
                >
                  {REGION_LABEL[r]}
                </button>
              ))}
            </div>
            <div className="hidden max-w-[9rem] text-right leading-tight md:block">
              <div className="truncate text-sm font-medium text-slate-800">{user.name}</div>
              <div className="truncate text-[11px] text-slate-500">
                {ROLE_LABEL[user.role]}{isHead && user.role === "MANAGER" ? "（處長）" : ""}・{REGION_LABEL[user.region]}
              </div>
            </div>
            <Link href="/account/security" className="btn-ghost hidden whitespace-nowrap !px-2 text-xs lg:inline-flex" title="帳號安全設定">安全設定</Link>
            <form action={logoutAction} className="shrink-0">
              <button className="btn-secondary whitespace-nowrap !px-2.5 sm:!px-3" title="登出" aria-label="登出"><LogOut size={15} /><span className="hidden sm:inline">登出</span></button>
            </form>
          </div>
        </header>
        {!user.mfaEnabled && (
          <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-800 sm:text-sm">
            請啟用兩步驟驗證（MFA）以保護您的帳號。<Link href="/account/security" className="ml-2 font-medium underline">立即設定</Link>
          </div>
        )}
        <IdleGuard pingUrl="/api/session/ping" logout={idleLogout} warnMs={idle?.warnMs} outMs={idle?.outMs} />
        <main className="flex-1 overflow-y-auto p-3 md:p-6">
          {children}
          <footer className="mb-16 mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-400">標「（範例）」者為虛構示範資料・其餘為公司內部機密資料，僅限授權人員使用</footer>
        </main>
      </div>
      <InternalXiaohua userId={user.id} region={user.region} role={isAdmin ? "admin" : user.role === "MANAGER" ? "manager" : "rep"} />
    </div>
  );
}
