"use client";

import { FormModal, Field, type ActionResult } from "@/components/ui";

export function InternalUploadModal({ action, types, canInternalOnly = true, forceInternal = false, label = "上傳文件" }: {
  action: (fd: FormData) => Promise<ActionResult>; types: [string, string][]; canInternalOnly?: boolean; forceInternal?: boolean; label?: string;
}) {
  return (
    <FormModal trigger={label} title={label} action={action} submitLabel="上傳" triggerClassName="btn-primary">
      <div className="grid grid-cols-2 gap-3">
        <Field label="文件類型 *"><select name="type" required className="input" defaultValue="">{<option value="" disabled>請選擇</option>}{types.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="期間" hint="YYYY-MM / YYYY-Qn / YYYY-Www，可空"><input name="period" className="input" maxLength={8} placeholder="2026-10" /></Field>
      </div>
      {canInternalOnly && !forceInternal && (
        <Field label="可見性"><select name="visibility" className="input" defaultValue="PARTNER_VISIBLE"><option value="PARTNER_VISIBLE">代理商可見</option><option value="INTERNAL_ONLY">僅內部（代理商入口看不到）</option></select></Field>
      )}
      {forceInternal && <p className="text-xs text-amber-700">內部文件區的檔案一律為「僅內部」。</p>}
      <Field label="備註"><input name="note" className="input" maxLength={300} /></Field>
      <Field label="檔案（.xlsx .xls .csv .pdf，20MB 以內）"><input name="file" type="file" required accept=".xlsx,.xls,.csv,.pdf" className="input" /></Field>
    </FormModal>
  );
}
