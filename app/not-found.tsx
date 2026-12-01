import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-4xl font-bold text-slate-300">404</p>
      <p className="text-lg font-semibold text-slate-800">找不到頁面或資料</p>
      <p className="max-w-md text-sm text-slate-500">此資料可能已被刪除，或您沒有檢視權限。</p>
      <Link className="btn-primary" href="/dashboard">回到儀表板</Link>
    </div>
  );
}
