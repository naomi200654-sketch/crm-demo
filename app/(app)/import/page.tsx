import Link from "next/link";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/scope";
import { PageHeader } from "@/components/server-ui";

export const dynamic = "force-dynamic";

function Card({ href, title, desc, formats, steps, admin }: {
  href: string; title: string; desc: string; formats: string; steps: string; admin?: boolean;
}) {
  return (
    <Link href={href} className="card block p-5 transition hover:border-brand-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-800">{title}</h2>
        {admin && <span className="badge bg-slate-100 text-slate-600">管理者</span>}
      </div>
      <p className="mt-2 text-sm text-slate-600">{desc}</p>
      <p className="mt-3 text-xs text-slate-500">支援格式：{formats}</p>
      <p className="mt-1 text-xs text-slate-500">建議步驟：{steps}</p>
    </Link>
  );
}

export default async function ImportCenterPage() {
  const s = await requireSession();
  const admin = isAdmin(s);
  return (
    <div className="space-y-4">
      <PageHeader
        title="匯入中心"
        subtitle="從這裡選擇要匯入的資料類型。先下載或對照欄位，再上傳檔案並確認結果。"
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {admin && (
          <Card
            href="/admin/import"
            title="客戶、價格書與特價"
            desc="匯入代理商客戶名單、名片聯絡人、價格書、特價（SPO）等主檔。可先預覽再確認寫入。"
            formats=".xlsx、.csv（10MB 以內）"
            steps="選擇類型 → 預覽欄位對應 → 檢查警告 → 確認匯入"
            admin
          />
        )}
        {admin && (
          <Card
            href="/admin/shipments"
            title="ERP 出貨紀錄"
            desc="上傳出貨 CSV，更新各代理商的出貨累計（影響庫存推算）。"
            formats=".csv，UTF-8（5MB 以內）"
            steps="依規定欄位準備檔案 → 上傳 → 系統檢核通過後入庫"
            admin
          />
        )}
        {admin && (
          <Card
            href="/admin/document-import"
            title="歷史文件批次匯入"
            desc="從伺服器匯入資料夾一次整理多份代理商文件（對應 inventory 或 mapping）。一般日常上傳請用「單份文件上傳」。"
            formats="資料夾內的 .xlsx、.xls、.csv、.pdf"
            steps="確認來源資料夾 → 預覽計畫 → 確認匯入"
            admin
          />
        )}
        <Card
          href="/documents"
          title="單份文件上傳"
          desc="上傳一份報告或附件到文件中心，例如月報、庫存表。不會自動拆成資料列。"
          formats=".xlsx、.xls、.csv、.pdf（20MB 以內）"
          steps="選擇文件類型與期間 → 選檔 → 上傳"
        />
      </div>
      {!admin && (
        <p className="text-sm text-slate-500">客戶名單、價格書、出貨等主檔匯入需由管理者操作。若您有檔案要交給業務處，請先上傳到文件中心或聯繫管理者。</p>
      )}
    </div>
  );
}
