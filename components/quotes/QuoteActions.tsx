"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { ActionButton, Field, FormModal } from "@/components/ui";
import { convertToOrder, decideQuote, deleteQuoteOrder, setQuoteStatus } from "@/app/actions/quotes";

export default function QuoteActions({ id, type, status, hasActiveOrder, hasOrder, isHead, canDelete, canEdit, printable }: {
  id: string; type: string; status: string; hasActiveOrder: boolean; hasOrder: boolean; isHead: boolean; canDelete: boolean; canEdit: boolean; printable: boolean;
}) {
  const router = useRouter();
  const isQuote = type === "QUOTE";
  const deletable = canDelete && (isQuote ? ["PENDING", "REJECTED", "CANCELLED"].includes(status) && !hasOrder : status === "CANCELLED");
  return (
    <>
      {canEdit && <Link href={`/quotes/${id}/edit`} className="btn-secondary">編輯</Link>}
      <Link href={`/quotes/new${type === "ORDER" ? "?type=order&copy=" : "?copy="}${id}`} className="btn-secondary">複製開新單</Link>
      {isQuote && printable && <Link href={`/quotes/${id}/print`} className="btn-secondary" target="_blank">列印報價單</Link>}
      {isQuote && status === "PENDING_APPROVAL" && isHead && (
        <>
          <FormModal trigger="核准特價" title="核准特價" triggerClassName="btn-primary" action={(fd) => decideQuote(id, "APPROVE", fd)}>
            <Field label="核准備註（選填）"><textarea name="note" className="input" rows={3} maxLength={300} /></Field>
          </FormModal>
          <FormModal trigger="駁回" title="駁回特價" triggerClassName="btn-danger" action={(fd) => decideQuote(id, "REJECT", fd)}>
            <Field label="駁回原因 *"><textarea name="note" className="input" rows={3} maxLength={300} required /></Field>
          </FormModal>
        </>
      )}
      {isQuote && status === "PENDING" && <ActionButton className="btn-primary" action={() => setQuoteStatus(id, "CONFIRMED")}>標記已確認</ActionButton>}
      {isQuote && status === "CONFIRMED" && !hasOrder && (
        <ActionButton className="btn-primary" confirmText="確定將此報價轉為訂單？" action={async () => {
          const r = await convertToOrder(id);
          if (r.ok && r.message) router.push(`/quotes/${r.message}`);
          return r;
        }}>轉訂單</ActionButton>
      )}
      {!isQuote && status === "CONFIRMED" && <ActionButton className="btn-primary" action={() => setQuoteStatus(id, "SHIPPED")}>標記已出貨</ActionButton>}
      {((isQuote && ["PENDING", "CONFIRMED", "PENDING_APPROVAL", "REJECTED"].includes(status) && !hasActiveOrder) || (!isQuote && status === "CONFIRMED")) && (
        <ActionButton className="btn-ghost text-amber-700" confirmText="確定取消？" action={() => setQuoteStatus(id, "CANCELLED")}>取消</ActionButton>
      )}
      {deletable && (
        <ActionButton className="btn-ghost text-red-600" confirmText="確定刪除？此動作無法復原。" action={async () => {
          const r = await deleteQuoteOrder(id);
          if (r.ok) router.push("/quotes");
          return r;
        }}>刪除</ActionButton>
      )}
    </>
  );
}
