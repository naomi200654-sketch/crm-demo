"use client";

import { useRouter } from "next/navigation";
import { ActionButton, Field, FormModal } from "@/components/ui";
import { deleteOpportunity, moveOpportunity, transferOpportunity, updateOpportunity } from "@/app/actions/opportunities";
import { OppFields, type OppDefaults, type OptCustomer, type OptProduct, type OptStage, type OptUser } from "./OppFields";

export default function OppDetailActions({ id, defaults, customers, products, stages, users, currentStageId, isLost, canTransfer, canDelete }: {
  id: string; defaults: OppDefaults; customers: OptCustomer[]; products: OptProduct[]; stages: OptStage[]; users: OptUser[];
  currentStageId: string; isLost: boolean; canTransfer: boolean; canDelete: boolean;
}) {
  const router = useRouter();
  return (
    <>
      <FormModal trigger="編輯" title="編輯商機" action={(fd) => updateOpportunity(id, fd)} wide>
        <OppFields customers={customers} products={products} stages={stages} users={users} defaults={defaults} withStage={false} withOwner={false} showLost={isLost} />
      </FormModal>
      <FormModal
        trigger="變更階段" title="變更階段" triggerClassName="btn-primary"
        action={(fd) => moveOpportunity(id, String(fd.get("stageId") ?? ""), String(fd.get("reason") ?? ""))}
      >
        <Field label="新階段 *">
          <select name="stageId" className="input" defaultValue={currentStageId} required>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.probability}%）</option>)}
          </select>
        </Field>
        <Field label="原因" hint="改為「Fail」時必填"><textarea name="reason" className="input" rows={3} maxLength={300} /></Field>
      </FormModal>
      {canTransfer && (
        <FormModal trigger="轉移負責業務" title="轉移負責業務" action={(fd) => transferOpportunity(id, fd)}>
          <Field label="新的負責業務 *">
            <select name="ownerId" className="input" defaultValue={defaults.ownerId} required>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        </FormModal>
      )}
      {canDelete && (
        <ActionButton
          className="btn-ghost text-red-600"
          confirmText="確定刪除此商機？階段異動紀錄也會一併刪除。"
          action={async () => {
            const r = await deleteOpportunity(id);
            if (r.ok) router.push("/opportunities");
            return r;
          }}
        >刪除</ActionButton>
      )}
    </>
  );
}
