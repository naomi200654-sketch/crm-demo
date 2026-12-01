"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-lg font-semibold text-slate-800">頁面發生錯誤</p>
      <p className="max-w-md text-sm text-slate-500">很抱歉，系統暫時無法完成您的請求。請重試；若持續發生，請聯絡管理員。{error.digest ? `（代碼：${error.digest}）` : ""}</p>
      <div className="flex gap-2">
        <button className="btn-primary" onClick={reset}>重新載入</button>
        <a className="btn-secondary" href="/dashboard">回到儀表板</a>
      </div>
    </div>
  );
}
