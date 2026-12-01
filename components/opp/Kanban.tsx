"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { moveOpportunity } from "@/app/actions/opportunities";
import { calcLineTotal, formatCompactUsd, formatCurrency, formatNumber, formatAsp } from "@/lib/format";
import { stageShort } from "@/lib/constants";
import { Tag } from "@/components/server-ui";

export type KStage = { id: string; name: string; color: string; probability: number; isLost: boolean };
export type KCard = {
  id: string; customer: string; isDemo?: boolean; model: string; application: string; qty: number; price: number; closeMonth: string;
  owner: string; stageId: string; probability: number;
};

const fc = (c: KCard, stages: KStage[]) => calcLineTotal(c.price, c.qty) * ((stages.find((s) => s.id === c.stageId)?.probability ?? 0) / 100);

function CardBody({ c, dragging }: { c: KCard; dragging?: boolean }) {
  return (
    <div className={clsx("rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-sm", dragging && "rotate-1 shadow-lg ring-2 ring-brand-500")}>
      <div className="flex flex-wrap items-center gap-1">
        <Link href={`/opportunities/${c.id}`} className="font-medium text-slate-800 hover:text-brand-700 hover:underline" onPointerDown={(e) => e.stopPropagation()}>{c.customer}</Link>
        {c.isDemo && <Tag tone="gray">範例</Tag>}
      </div>
      <div className="mt-0.5 text-xs text-slate-500">{c.model}{c.application ? `・${c.application}` : ""}</div>
      <div className="mt-2 text-xs tabular-nums text-slate-700">{formatNumber(c.qty)} × {formatAsp(c.price)} = <span className="font-semibold">{formatCurrency(calcLineTotal(c.price, c.qty))}</span></div>
      <dl className="mt-2 space-y-0.5 text-[11px] text-slate-500">
        <div className="flex justify-between"><dt>預計量產月</dt><dd>{c.closeMonth.replace("-", "/")}</dd></div>
        <div className="flex justify-between"><dt>業務</dt><dd>{c.owner}</dd></div>
      </dl>
    </div>
  );
}

function DraggableCard({ c }: { c: KCard }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: c.id });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={clsx("cursor-grab touch-none active:cursor-grabbing", isDragging && "opacity-30")}>
      <CardBody c={c} />
    </div>
  );
}

function Column({ stage, cards, stages }: { stage: KStage; cards: KCard[]; stages: KStage[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const total = cards.reduce((a, c) => a + calcLineTotal(c.price, c.qty), 0);
  const weighted = cards.reduce((a, c) => a + fc(c, stages), 0);
  return (
    <div className="flex w-[272px] shrink-0 flex-col rounded-xl bg-slate-100">
      <div className="rounded-t-xl border-t-4 px-3 py-2" style={{ borderColor: stage.color }}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-700">{stage.name}{stageShort(stage.name) ? <span className="ml-1 font-normal text-slate-500">{stageShort(stage.name)}</span> : null} <span className="font-normal text-slate-500">{stage.probability}%</span></span>
          <span className="badge bg-white text-slate-600">{cards.length}</span>
        </div>
        <div className="text-xs tabular-nums text-slate-500">總額 {formatCompactUsd(total)}・加權預估 {formatCompactUsd(weighted)}</div>
      </div>
      <div ref={setNodeRef} className={clsx("min-h-[8rem] flex-1 space-y-2 overflow-y-auto rounded-b-xl p-2 transition", isOver && "bg-brand-100/60")} style={{ maxHeight: "calc(100vh - 20rem)" }}>
        {cards.map((c) => <DraggableCard key={c.id} c={c} />)}
      </div>
    </div>
  );
}

export default function Kanban({ stages, initial }: { stages: KStage[]; initial: KCard[] }) {
  const [cards, setCards] = useState(initial);
  const [active, setActive] = useState<KCard | null>(null);
  const [pendingMove, setPendingMove] = useState<{ card: KCard; stageId: string } | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const router = useRouter();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function commit(card: KCard, stageId: string, why: string) {
    const prev = card.stageId;
    setError(null);
    setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, stageId } : c)));
    start(async () => {
      try {
        const r = await moveOpportunity(card.id, stageId, why);
        if (!r.ok) throw new Error(r.error);
        router.refresh();
      } catch (e) {
        setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, stageId: prev } : c)));
        setError(e instanceof Error ? e.message : "移動失敗");
      }
    });
  }

  function onEnd(e: DragEndEvent) {
    setActive(null);
    const card = cards.find((c) => c.id === e.active.id);
    const stageId = e.over ? String(e.over.id) : null;
    if (!card || !stageId || stageId === card.stageId) return;
    const target = stages.find((s) => s.id === stageId);
    if (target?.isLost) {
      setReason("");
      setPendingMove({ card, stageId });
      return;
    }
    commit(card, stageId, "看板拖曳調整階段");
  }

  const target = pendingMove ? stages.find((s) => s.id === pendingMove.stageId) : null;
  const from = pendingMove ? stages.find((s) => s.id === pendingMove.card.stageId) : null;

  return (
    <>
      {error && <p className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <DndContext sensors={sensors} onDragStart={(e: DragStartEvent) => setActive(cards.find((c) => c.id === e.active.id) ?? null)} onDragEnd={onEnd} onDragCancel={() => setActive(null)}>
        <div className="flex max-w-full gap-3 overflow-x-auto pb-3">
          {stages.map((s) => <Column key={s.id} stage={s} stages={stages} cards={cards.filter((c) => c.stageId === s.id)} />)}
        </div>
        <DragOverlay>{active ? <div className="w-[272px]"><CardBody c={active} dragging /></div> : null}</DragOverlay>
      </DndContext>
      {pendingMove && target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            className="card w-full max-w-md space-y-3 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (target.isLost && !reason.trim()) return;
              commit(pendingMove.card, pendingMove.stageId, reason.trim());
              setPendingMove(null);
            }}
          >
            <h3 className="font-semibold">階段變更：{pendingMove.card.customer}</h3>
            <p className="text-sm text-slate-600">{from?.name} → <span className="font-semibold">{target.name}</span>（機率 {target.probability}%）</p>
            <label className="label">{target.isLost ? "失敗原因 *" : "變更原因（選填）"}</label>
            <textarea className="input" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus required={target.isLost}
              placeholder={target.isLost ? "例：價格、競品方案、客戶專案取消…" : "例：客戶完成評估、取得樣品回饋…"} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPendingMove(null)}>取消</button>
              <button className={target.isLost ? "btn-danger" : "btn-primary"} type="submit">確認變更</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
