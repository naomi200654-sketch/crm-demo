"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, X } from "lucide-react";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import BulkPasswordResult, { type PasswordResultRow } from "@/components/admin/BulkPasswordResult";
import { parseTabularFileAction } from "@/app/actions/tabular";
import { bulkCreatePartnerUsers, type BulkRowError } from "@/app/actions/user-bulk";
import { PARTNER_USER_COLUMNS } from "@/lib/import/type-columns";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;

export default function PartnerUserBulkCreate() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<BulkRowError[]>([]);
  const [created, setCreated] = useState<PasswordResultRow[] | null>(null);

  const close = () => {
    setOpen(false);
    setErr(null);
    setRowErrors([]);
    setCreated(null);
  };

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        <Building2 size={15} />批次建立代理商帳號
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-8">
      <div className="card w-full max-w-5xl space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800">批次建立代理商入口帳號</h2>
          <button type="button" className="text-slate-400 hover:text-slate-700" onClick={close} aria-label="關閉">
            <X size={18} />
          </button>
        </div>

        {created ? (
          <BulkPasswordResult rows={created} onClose={close} />
        ) : (
          <>
            <p className="text-sm text-slate-600">
              支援從 Excel 貼上或上傳 .xlsx／.csv（單次最多 200 列，全有或全無）。代理商必須為啟用狀態且已設定入口代碼（portalSlug）；帳號為 3–40 碼小寫英數字及 . _ -。
            </p>
            <BulkPasteDropzone
              columns={PARTNER_USER_COLUMNS}
              templateHref="/admin/users/template?type=partner"
              templateLabel="下載 Excel 範本"
              disabled={pending}
              allOrNothing
              parseFile={async (file) => {
                const fd = new FormData();
                fd.set("file", file);
                return parseTabularFileAction(fd);
              }}
              validateRow={(r) => {
                const e: string[] = [];
                if (!(r.distributorCode ?? "").trim()) e.push("缺少代理商代碼");
                const un = (r.username ?? "").trim().toLowerCase();
                if (!un) e.push("缺少帳號");
                else if (!USERNAME_RE.test(un)) e.push("帳號須為 3–40 碼小寫英數字、. _ -");
                if (!(r.name ?? "").trim()) e.push("缺少姓名");
                const email = (r.email ?? "").trim().toLowerCase();
                if (!email) e.push("缺少 Email");
                else if (!EMAIL_RE.test(email)) e.push("Email 格式不正確");
                return e;
              }}
              confirmLabel="確認建立代理商帳號"
              onConfirm={(recs) => {
                start(async () => {
                  setErr(null);
                  setRowErrors([]);
                  const res = await bulkCreatePartnerUsers(recs);
                  if (!res.ok) {
                    setErr(res.error);
                    setRowErrors(res.rowErrors ?? []);
                    return;
                  }
                  setCreated(
                    res.created.map((u) => ({
                      name: u.name,
                      account: `${u.username}（${u.email}）`,
                      initialPassword: u.initialPassword,
                      loginUrl: `/partner/${u.portalSlug}/login`,
                    })),
                  );
                  router.refresh();
                });
              }}
            />

            {pending && <p className="text-sm text-slate-500">建立中，請稍候…</p>}
            {err && (
              <div className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                <p className="font-medium">{err}</p>
                {rowErrors.length > 0 && (
                  <ul className="list-disc pl-5 text-xs">
                    {rowErrors.map((re) => (
                      <li key={re.row}>第 {re.row} 列：{re.errors.join("；")}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
