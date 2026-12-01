import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** Forecast = qty × price × 機率%，四捨五入到分（避免浮點累積誤差） */
export function forecastAmount(qty: number, price: number, probability: number): number {
  return Math.round(qty * price * probability + 1e-9) / 100;
}

export type FcRow = {
  id: string; customerId: string; customerName: string; region: string; distributorId: string | null; distributorName: string | null;
  ownerId: string; ownerName: string; productId: string; model: string; stageId: string; stageName: string; probability: number;
  qty: number; price: number; closeMonth: string; forecast: number;
};

/** Forecast = qty × price × 階段機率；呼叫端需傳入已套用 scope 的 where */
export async function loadForecastRows(where: Prisma.OpportunityWhereInput): Promise<FcRow[]> {
  const opps = await prisma.opportunity.findMany({
    where,
    select: {
      id: true, qty: true, price: true, closeMonth: true, ownerId: true, productId: true, stageId: true,
      customer: { select: { id: true, name: true, region: true, distributorId: true, distributor: { select: { name: true } } } },
      owner: { select: { name: true } }, product: { select: { model: true } }, stage: { select: { name: true, probability: true } },
    },
  });
  return opps.map((o) => ({
    id: o.id, customerId: o.customer.id, customerName: o.customer.name, region: o.customer.region,
    distributorId: o.customer.distributorId, distributorName: o.customer.distributor?.name ?? null,
    ownerId: o.ownerId, ownerName: o.owner.name, productId: o.productId, model: o.product.model,
    stageId: o.stageId, stageName: o.stage.name, probability: o.stage.probability,
    qty: o.qty, price: o.price, closeMonth: o.closeMonth, forecast: forecastAmount(o.qty, o.price, o.stage.probability),
  }));
}

/** 以「分」為整數累加後再換回，避免浮點累積誤差 */
export const sumForecast = (rows: { forecast: number }[]) => rows.reduce((a, r) => a + Math.round(r.forecast * 100), 0) / 100;

/** 樞紐：月份 × 產品 */
export function pivot(rows: FcRow[]) {
  const months = [...new Set(rows.map((r) => r.closeMonth))].sort();
  const models = [...new Set(rows.map((r) => r.model))].sort();
  const cell = new Map<string, number>();
  for (const r of rows) cell.set(`${r.closeMonth}|${r.model}`, (cell.get(`${r.closeMonth}|${r.model}`) ?? 0) + r.forecast);
  return {
    months, models,
    get: (m: string, p: string) => cell.get(`${m}|${p}`) ?? 0,
    monthTotal: (m: string) => models.reduce((a, p) => a + (cell.get(`${m}|${p}`) ?? 0), 0),
    modelTotal: (p: string) => months.reduce((a, m) => a + (cell.get(`${m}|${p}`) ?? 0), 0),
  };
}
