"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { approveRegistration, reconfirmRegistration, rejectRegistration, reviewOpeningChange } from "@/lib/internal/review";
import { fail } from "@/lib/form";
import type { ActionResult } from "@/components/ui";

const idOf = (v: unknown) => String(v ?? "").slice(0, 40);

export async function approveRegAction(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    await approveRegistration(s, idOf(id), fd.get("confirmed") === "on");
    revalidatePath("/registrations"); revalidatePath("/customers");
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function rejectRegAction(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const s = await requireSession();
    await rejectRegistration(s, idOf(id), String(fd.get("reason") ?? ""));
    revalidatePath("/registrations");
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function reviewOpeningAction(id: string, approve: boolean): Promise<ActionResult> {
  try {
    const s = await requireSession();
    await reviewOpeningChange(s, idOf(id), approve === true);
    revalidatePath("/registrations");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function reconfirmRegAction(id: string): Promise<ActionResult> {
  try {
    const s = await requireSession();
    await reconfirmRegistration(s, idOf(id));
    revalidatePath("/registrations");
    return { ok: true, message: "已重新確認，有效期延長 3 個月" };
  } catch (e) { return fail(e); }
}
