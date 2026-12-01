import { requireSession } from "@/lib/session";

export const dynamic = "force-dynamic";

/** 列印用版面：不含側邊欄與頂列，仍需登入 */
export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return <div className="min-h-screen bg-slate-200 p-4 print:bg-white print:p-0">{children}</div>;
}
