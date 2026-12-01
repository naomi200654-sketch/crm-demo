/**
 * [Phase 2 掛點] 領域事件。目前沒有任何訂閱者（不呼叫 AI、不改資料）；日後 AI 週報、異常雷達、晨報可在這裡 subscribe。
 * 呼叫端在主要寫入成功後 emit；handler 例外一律吞掉，不影響主流程。稽核仍由各 action 的 logAudit 負責，這裡不重複寫。
 */
export type DomainEvent =
  | { type: "stageChanged"; opportunityId: string; fromStageId: string | null; toStageId: string; userId: string; reason?: string | null }
  | { type: "visitCreated"; visitId: string; customerId: string; userId: string }
  | { type: "posUploaded"; distributorId: string; rows: number; userId: string }
  | { type: "quoteBelowFloor"; quoteId: string; productId: string; unitPrice: number; floorPrice: number; userId: string }
  | { type: "importApplied"; batchId: string; kind: string; userId: string }
  | { type: "opportunitiesAutoClosed"; ids: string[]; userId: string };

type Handler = (e: DomainEvent) => void | Promise<void>;
const handlers = new Set<Handler>();

export function subscribe(h: Handler): () => void { handlers.add(h); return () => handlers.delete(h); }

export async function emit(e: DomainEvent): Promise<void> {
  for (const h of handlers) { try { await h(e); } catch (err) { console.error("[events] handler failed", e.type, err); } }
}
