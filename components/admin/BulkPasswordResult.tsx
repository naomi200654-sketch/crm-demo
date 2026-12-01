"use client";

import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { toCsvText } from "@/lib/csv";

export type PasswordResultRow = {
  name: string;
  account: string;
  initialPassword: string;
  loginUrl: string;
};

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export default function BulkPasswordResult({
  rows,
  onClose,
}: {
  rows: PasswordResultRow[];
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copyAll = async () => {
    const header = ["姓名", "帳號/Email", "初始密碼", "登入網址"].join("\t");
    const lines = rows.map((r) => [r.name, r.account, r.initialPassword, r.loginUrl].join("\t"));
    try {
      await navigator.clipboard.writeText([header, ...lines].join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.alert("無法存取剪貼簿，請手動選取或改用下載 CSV");
    }
  };

  const downloadCsv = () => {
    const csv = toCsvText([
      ["姓名", "帳號/Email", "初始密碼", "登入網址"],
      ...rows.map((r) => [r.name, r.account, r.initialPassword, r.loginUrl]),
    ]);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `initial-passwords-${todayYmd()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
        此密碼只顯示一次，請以安全管道個別交付；對方首次登入需改密碼並綁定 MFA。關閉此視窗後將無法再檢視密碼。
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-700">
          已成功建立 <span className="font-semibold text-emerald-700">{rows.length}</span> 個帳號
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary btn-sm" onClick={() => void copyAll()}>
            {copied ? <><Check size={14} />已複製</> : <><Copy size={14} />複製全部</>}
          </button>
          <button type="button" className="btn-secondary btn-sm" onClick={downloadCsv}>
            <Download size={14} />下載 CSV
          </button>
        </div>
      </div>

      <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">姓名</th>
              <th className="th">帳號 / Email</th>
              <th className="th">初始密碼</th>
              <th className="th">登入網址</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((r, idx) => (
              <tr key={`${r.account}-${idx}`}>
                <td className="td font-medium">{r.name}</td>
                <td className="td font-mono text-xs">{r.account}</td>
                <td className="td select-all font-mono text-xs font-semibold text-slate-900">{r.initialPassword}</td>
                <td className="td font-mono text-xs text-slate-600">{r.loginUrl}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end pt-1">
        <button type="button" className="btn-primary" onClick={onClose}>
          我已保存並關閉
        </button>
      </div>
    </div>
  );
}
