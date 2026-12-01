import { demoMode, IDLE_TIMEOUT_MS, showDemoAccounts } from "@/lib/security/config";
import LoginForm from "./login-form";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { APP_NAME, APP_TAGLINE } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ from?: string; reason?: string }> }) {
  const { from, reason } = await searchParams;
  if (await getSession()) redirect("/dashboard"); // 以伺服器端 session 判斷（cookie 內 JWT 可能已閒置失效）
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 to-brand-50 p-4">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-bold text-slate-800">{APP_NAME}</h1>
        <p className="mt-1 text-sm text-slate-500">{APP_TAGLINE}</p>
      </div>
      {reason === "idle" && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">閒置超過 {IDLE_TIMEOUT_MS / 60000} 分鐘，已自動登出，請重新登入。</p>}
      <LoginForm from={typeof from === "string" ? from.slice(0, 300) : ""} showDemo={showDemoAccounts()} isDemo={demoMode()} />
      <a href="/guide" className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-cm-blue shadow-sm ring-1 ring-cm-mist hover:ring-cm-sky focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cm-blue">📘 第一次使用？看小驊操作手冊</a>
    </main>
  );
}
