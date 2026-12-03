import type { Metadata } from "next";
import GuideClient from "@/components/guide/GuideClient";
import type { GuideRole } from "@/components/guide/guide-content";

export const metadata: Metadata = {
  title: "操作手冊｜業務 CRM 示範站",
  description: "第一次使用業務 CRM 示範站？跟小驊一起 5 分鐘上手。",
};

/** 公開的操作手冊：純靜態內容，不讀資料庫、不需登入（middleware 放行 /guide）。 */
export default async function GuidePage({ searchParams }: { searchParams: Promise<{ role?: string; view?: string }> }) {
  const { role, view } = await searchParams;
  const initial: GuideRole = role === "manager" || role === "partner" ? role : "rep";
  // view=partner（代理商入口連進來）：只顯示代理商內容，不能切換到內部角色
  return <GuideClient initialRole={view === "partner" ? "partner" : initial} partnerOnly={view === "partner"} />;
}
