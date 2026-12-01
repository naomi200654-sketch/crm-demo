"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Users, X } from "lucide-react";
import BulkPasteDropzone from "@/components/ui/BulkPasteDropzone";
import BulkPasswordResult, { type PasswordResultRow } from "@/components/admin/BulkPasswordResult";
import { parseTabularFileAction } from "@/app/actions/tabular";
import { bulkCreateInternalUsers, type BulkRowError } from "@/app/actions/user-bulk";
import { INTERNAL_USER_COLUMNS } from "@/lib/import/type-columns";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES = new Set(["ADMIN", "MANAGER", "REP", "管理者", "主管", "業務"]);
const VALID_REGIONS = new Set(["TW", "CN", "台灣", "臺灣", "大陸", "中國大陸", "中國"]);
const VALID_BOOL = new Set(["", "是", "否", "Y", "N", "YES", "NO", "TRUE", "FALSE", "1", "0"]);

export default function UserBulkCreate() {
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
        <Users size={15} />批次建立同仁
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-8">
      <div className="card w-full max-w-5xl space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800">批次建立內部同仁</h2>
          <button type="button" className="text-slate-400 hover:text-slate-700" onClick={close} aria-label="關閉">
            <X size={18} />
          </button>
        </div>

        {created ? (
          <BulkPasswordResult rows={created} onClose={close} />
        ) : (
          <>
            <p className="text-sm text-slate-600">
              支援從 Excel 貼上或上傳 .xlsx／.csv（單次最多 200 列，全有或全無）。角色可填 ADMIN/MANAGER/REP 或「管理者/主管/業務」；區域可填 TW/CN 或「台灣/中國大陸」；負責代理商代碼多個以逗號、頓號或分號分隔。
            </p>
            <BulkPasteDropzone
              columns={INTERNAL_USER_COLUMNS}
              templateHref="/admin/users/template?type=internal"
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
                const email = (r.email ?? "").trim().toLowerCase();
                if (!email) e.push("缺少 Email");
                else if (!EMAIL_RE.test(email)) e.push("Email 格式不正確");
                if (!(r.name ?? "").trim()) e.push("缺少姓名");
                const roleRaw = (r.role ?? "").trim();
                if (!roleRaw) e.push("缺少角色");
                else if (!VALID_ROLES.has(roleRaw.toUpperCase()) && !VALID_ROLES.has(roleRaw)) e.push("角色需為 ADMIN/MANAGER/REP 或 管理者/主管/業務");
                const regRaw = (r.region ?? "").trim();
                if (!regRaw) e.push("缺少區域");
                else if (!VALID_REGIONS.has(regRaw.toUpperCase()) && !VALID_REGIONS.has(regRaw)) e.push("區域需為 TW/CN 或 台灣/中國大陸");
                const headRaw = (r.isDivisionHead ?? "").trim();
                if (headRaw && !VALID_BOOL.has(headRaw.toUpperCase()) && !VALID_BOOL.has(headRaw)) e.push("處長請填 是/否 或 Y/N");
                return e;
              }}
              confirmLabel="確認建立同仁"
              onConfirm={(recs) => {
                start(async () => {
                  setErr(null);
                  setRowErrors([]);
                  const res = await bulkCreateInternalUsers(recs);
                  if (!res.ok) {
                    setErr(res.error);
                    setRowErrors(res.rowErrors ?? []);
                    return;
                  }
                  setCreated(
                    res.created.map((u) => ({
                      name: u.name,
                      account: u.email,
                      initialPassword: u.initialPassword,
                      loginUrl: "/login",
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
