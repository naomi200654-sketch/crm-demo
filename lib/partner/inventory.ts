import { computeInventory } from "@/lib/inventory";
import type { PartnerCtx } from "@/lib/partner/tenant";

/** 推算庫存（期初 + 原廠出貨累計 − POS，截至前一個月底）；只含型號與數量 */
export async function partnerInventory(ctx: PartnerCtx) {
  const { rows, cutoff } = await computeInventory(ctx.distributorId);
  return {
    cutoff,
    rows: rows.map((r) => ({ model: r.model, family: r.family, opening: r.opening, shipped: r.shipped, pos: r.pos, stock: r.stock })),
  };
}
