"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { activatePriceBook, approveSpo, createPriceBook, createSpo, rejectSpo, submitSpo, upsertEntry } from "@/lib/pricing/admin";
import { confirmOrder, rejectOrder, setOrderStatus, updateLineQuoteNo } from "@/lib/internal/orders";
import { fail } from "@/lib/form";
import type { ActionResult } from "@/components/ui";

const obj = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
const done = (...paths: string[]): ActionResult => { paths.forEach((p) => revalidatePath(p)); return { ok: true }; };

export async function createPriceBookAction(fd: FormData): Promise<ActionResult> {
  try { const s = await requireSession(); await createPriceBook(s, obj(fd)); return done("/pricing"); } catch (e) { return fail(e); }
}
export async function upsertEntryAction(fd: FormData): Promise<ActionResult> {
  try { const s = await requireSession(); await upsertEntry(s, obj(fd)); return done("/pricing"); } catch (e) { return fail(e); }
}
export async function activatePriceBookAction(id: string): Promise<ActionResult> {
  try { const s = await requireSession(); await activatePriceBook(s, id); return done("/pricing"); } catch (e) { return fail(e); }
}
export async function createSpoAction(fd: FormData): Promise<ActionResult> {
  try { const s = await requireSession(); await createSpo(s, obj(fd)); return done("/pricing"); } catch (e) { return fail(e); }
}
export async function submitSpoAction(id: string): Promise<ActionResult> {
  try { const s = await requireSession(); await submitSpo(s, id); return done("/pricing"); } catch (e) { return fail(e); }
}
export async function approveSpoAction(id: string): Promise<ActionResult> {
  try { const s = await requireSession(); await approveSpo(s, id); return done("/pricing"); } catch (e) { return fail(e); }
}
export async function rejectSpoAction(id: string, fd: FormData): Promise<ActionResult> {
  try { const s = await requireSession(); await rejectSpo(s, id, String(fd.get("reason") ?? "")); return done("/pricing"); } catch (e) { return fail(e); }
}

export async function confirmOrderAction(id: string): Promise<ActionResult> {
  try { const s = await requireSession(); await confirmOrder(s, id); return done("/distributor-orders"); } catch (e) { return fail(e); }
}
export async function rejectOrderAction(id: string, fd: FormData): Promise<ActionResult> {
  try { const s = await requireSession(); await rejectOrder(s, id, String(fd.get("reason") ?? "")); return done("/distributor-orders", "/pricing"); } catch (e) { return fail(e); }
}
export async function orderStatusAction(id: string, to: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    if (to !== "SHIPPED" && to !== "CANCELLED") throw new Error("狀態不正確");
    await setOrderStatus(s, id, to); return done("/distributor-orders", "/pricing");
  } catch (e) { return fail(e); }
}

/** 內部審核：修改某行 ERP 報價單號 */
export async function updateLineQuoteAction(orderId: string, lineId: string, fd: FormData): Promise<ActionResult> {
  try { const s = await requireSession(); const picked = fd.get("quoteNo");
    const v = typeof picked === "string" ? picked.trim() : "";
    await updateLineQuoteNo(s, orderId, lineId, v); return done("/distributor-orders"); } catch (e) { return fail(e); }
}
