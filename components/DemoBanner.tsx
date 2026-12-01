import { demoMode } from "@/lib/security/config";

export default function DemoBanner() {
  if (!demoMode()) return null;
  return (
    <div
      role="status"
      className="demo-banner flex h-9 w-full items-center justify-center overflow-hidden whitespace-nowrap border-b border-amber-600/30 bg-amber-400 px-3 text-center text-xs text-amber-950 sm:text-sm"
    >
      <span className="shrink-0 font-bold">示範站．虛構資料</span>
      <span className="mx-1.5 hidden sm:inline" aria-hidden="true">|</span>
      <span className="ml-1.5 truncate sm:ml-0">所有公司、客戶、料號與價格皆為虛構，資料每日自動重置；請勿輸入真實資料</span>
    </div>
  );
}
