import "server-only";
import { prisma } from "@/lib/prisma";
import { currentYearMonth } from "@/lib/format";

/** 本月 1 日 00:00（台北）＝「上個月底」截止點（不含） */
export function cutoffDate(now = new Date()): Date {
  const { year, month } = currentYearMonth(now);
  return new Date(`${year}-${String(month).padStart(2, "0")}-01T00:00:00+08:00`);
}

export type InventoryRow = { productId: string; model: string; family: string; opening: number; shipped: number; pos: number; stock: number };

/**
 * 推算庫存 = 期初 + 原廠出貨累計 − POS 銷售（截至上個月底）。
 * 僅回傳數量（不含任何單價/底價），可安全提供給代理商入口。
 */
export async function computeInventory(distributorId: string, now = new Date()): Promise<{ rows: InventoryRow[]; cutoff: Date }> {
  const cutoff = cutoffDate(now);
  const [openings, ships, pos, products] = await Promise.all([
    prisma.inventoryOpening.findMany({ where: { distributorId }, select: { productId: true, qty: true } }),
    prisma.shipment.groupBy({ by: ["productId"], where: { distributorId, shipDate: { lt: cutoff } }, _sum: { qty: true } }),
    prisma.posSale.groupBy({ by: ["productId"], where: { distributorId, saleDate: { lt: cutoff } }, _sum: { qty: true } }),
    prisma.product.findMany({ select: { id: true, model: true, family: true } }),
  ]);
  const o = new Map(openings.map((x) => [x.productId, x.qty]));
  const sh = new Map(ships.map((x) => [x.productId, x._sum.qty ?? 0]));
  const ps = new Map(pos.map((x) => [x.productId, x._sum.qty ?? 0]));
  const ids = new Set([...o.keys(), ...sh.keys(), ...ps.keys()]);
  const rows = products
    .filter((p) => ids.has(p.id))
    .map((p) => {
      const opening = o.get(p.id) ?? 0, shipped = sh.get(p.id) ?? 0, posQ = ps.get(p.id) ?? 0;
      return { productId: p.id, model: p.model, family: p.family, opening, shipped, pos: posQ, stock: opening + shipped - posQ };
    })
    .sort((a, b) => a.model.localeCompare(b.model));
  return { rows, cutoff };
}
