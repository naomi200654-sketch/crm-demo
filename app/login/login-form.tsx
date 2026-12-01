"use client";

import Link from "next/link";
import AuthFlow from "@/components/auth/AuthFlow";
import { loginAction } from "./actions";

const DEMO = [
  ["admin@demo.tw", "處長（管理者）", "ADMIN・全部"],
  ["manager@demo.tw", "王經理", "MANAGER・處長"],
  ["manager2@demo.tw", "張經理", "MANAGER・非處長"],
  ["rep.tw1@demo.tw", "林志強", "REP・台灣"],
  ["rep.tw2@demo.tw", "蔡雅惠", "REP・台灣"],
  ["rep.cn1@demo.tw", "陳偉", "REP・大陸"],
  ["rep.cn2@demo.tw", "劉芳", "REP・大陸"],
].map(([id, label, role]) => ({ id, label, role, password: "demo1234" }));

export default function LoginForm({ from, showDemo, isDemo = false }: { from: string; showDemo: boolean; isDemo?: boolean }) {
  return (
    <div className="w-full max-w-md">
      <AuthFlow action={loginAction} identifierLabel="電子郵件" identifierType="email" from={from} demo={showDemo ? DEMO : undefined} />
      {isDemo && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs text-amber-900">
          代理商入口示範：
          <Link href="/partner/D-HS-TW/login" className="font-medium text-brand-700 underline hover:text-brand-900">
            /partner/D-HS-TW/login（台灣）
          </Link>
          、
          <Link href="/partner/D-NH-CN/login" className="font-medium text-brand-700 underline hover:text-brand-900">
            /partner/D-NH-CN/login（大陸）
          </Link>
        </p>
      )}
      <p className="mt-3 text-center text-xs text-slate-400">代理商請由原廠提供的專屬入口網址登入（/partner/代碼/login）</p>
    </div>
  );
}
