import type { Metadata } from "next";
import DemoBanner from "@/components/DemoBanner";
import { demoMode } from "@/lib/security/config";
import "./globals.css";

export const metadata: Metadata = {
  title: "業務 CRM 示範站",
  description: "兩岸業務與代理商 Design-Win 管理系統（範例資料）",
};

// 全站動態渲染：CSP 的 nonce 每次請求不同，Next 才能把它套用到自己的 script 標籤
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW">
      <body className={demoMode() ? "demo-on" : undefined}>
        <DemoBanner />
        {children}
      </body>
    </html>
  );
}
