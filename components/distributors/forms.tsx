"use client";

import { FormModal, Field } from "@/components/ui";
import type { ActionResult } from "@/components/ui";
import {
  createDistributor, updateDistributor, transferDistributor, createDistContact, updateDistContact,
} from "@/app/actions/distributors";
import { PAYMENT_TERMS, REGION_LABEL } from "@/lib/constants";

type Opt = { id: string; name: string };
export type DistDefaults = {
  name?: string; code?: string; region?: string; ownerId?: string | null; note?: string | null;
  contractStart?: string; contractEnd?: string; paymentTerms?: string | null; creditLimit?: number; rebatePct?: number; isActive?: boolean;
  portalSlug?: string | null; brandColor?: string | null; logo?: string | null;
};

export function DistributorFormModal({
  id, defaults = {}, owners, label, className = "btn-primary",
}: { id?: string; defaults?: DistDefaults; owners: Opt[]; label: string; className?: string }) {
  const action = (fd: FormData): Promise<ActionResult> => (id ? updateDistributor(id, fd) : createDistributor(fd));
  return (
    <FormModal trigger={label} title={id ? "編輯代理商" : "新增代理商"} action={action} triggerClassName={className} wide>
      <div className="grid grid-cols-2 gap-3">
        <Field label="代理商名稱 *"><input name="name" className="input" defaultValue={defaults.name} required maxLength={120} /></Field>
        <Field label="代碼 *" hint="如 D-WPG-TW"><input name="code" className="input font-mono uppercase" defaultValue={defaults.code} required maxLength={32} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="區域 *">
          <select name="region" className="input" defaultValue={defaults.region ?? "TW"}>
            {(["TW", "CN"] as const).map((r) => <option key={r} value={r}>{REGION_LABEL[r]}（{r}）</option>)}
          </select>
        </Field>
        <Field label="負責業務">
          <select name="ownerId" className="input" defaultValue={defaults.ownerId ?? ""}>
            <option value="">（未指定）</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="合約起始日"><input name="contractStart" type="date" className="input" defaultValue={defaults.contractStart} /></Field>
        <Field label="合約結束日"><input name="contractEnd" type="date" className="input" defaultValue={defaults.contractEnd} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="付款條件">
          <select name="paymentTerms" className="input" defaultValue={defaults.paymentTerms ?? ""}>
            <option value="">（未指定）</option>
            {PAYMENT_TERMS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="信用額度 (USD)"><input name="creditLimit" type="number" min={0} step="1000" className="input" defaultValue={defaults.creditLimit ?? 0} /></Field>
        <Field label="折讓率 (%)"><input name="rebatePct" type="number" min={0} max={100} step="0.01" className="input" defaultValue={defaults.rebatePct ?? 0} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="入口代碼" hint="/partner/代碼/login；空白=同代理商代碼"><input name="portalSlug" className="input font-mono" defaultValue={defaults.portalSlug ?? ""} maxLength={40} /></Field>
        <Field label="品牌色" hint="#RRGGBB，僅作代理商入口識別色（裝飾），可空"><input name="brandColor" className="input font-mono" defaultValue={defaults.brandColor ?? ""} maxLength={7} placeholder="#004DA0" /></Field>
        <Field label="Logo 路徑" hint="本機 /logos/xxx.png，可空"><input name="logo" className="input font-mono" defaultValue={defaults.logo ?? ""} maxLength={200} /></Field>
      </div>
      <Field label="備註"><textarea name="note" className="input" rows={2} defaultValue={defaults.note ?? ""} maxLength={1000} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={defaults.isActive ?? true} /> 合作中（啟用）</label>
    </FormModal>
  );
}

export function TransferDistributorModal({ id, owners, currentOwnerId }: { id: string; owners: Opt[]; currentOwnerId: string | null }) {
  return (
    <FormModal trigger="轉移負責業務" title="轉移負責業務" action={(fd) => transferDistributor(id, fd)} submitLabel="轉移">
      <Field label="新負責業務 *">
        <select name="ownerId" className="input" defaultValue={currentOwnerId ?? ""} required>
          <option value="" disabled>請選擇</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </Field>
    </FormModal>
  );
}

export function DistContactModal({
  distributorId, id, defaults = {}, label, className = "btn-secondary",
}: {
  distributorId?: string; id?: string; label: string; className?: string;
  defaults?: { name?: string; title?: string | null; email?: string | null; phone?: string | null; isPrimary?: boolean };
}) {
  const action = (fd: FormData): Promise<ActionResult> => (id ? updateDistContact(id, fd) : createDistContact(distributorId!, fd));
  return (
    <FormModal trigger={label} title={id ? "編輯聯絡人" : "新增聯絡人"} action={action} triggerClassName={className}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="姓名 *"><input name="name" className="input" defaultValue={defaults.name} required maxLength={80} /></Field>
        <Field label="職稱"><input name="title" className="input" defaultValue={defaults.title ?? ""} maxLength={80} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email"><input name="email" type="email" className="input" defaultValue={defaults.email ?? ""} maxLength={120} /></Field>
        <Field label="電話"><input name="phone" className="input" defaultValue={defaults.phone ?? ""} maxLength={40} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isPrimary" defaultChecked={defaults.isPrimary} /> 主要聯絡人</label>
    </FormModal>
  );
}
