"use server";

import { cookies } from "next/headers";
import { getSession, REGION_FILTER_COOKIE, sessionBlocked } from "@/lib/session";

/** 區域（TW/CN）僅為檢視篩選維度，不改變權限範圍；內部角色皆可切換 */
export async function setRegionFilter(value: string) {
  const s = await getSession();
  if (!s || s.role === "DISTRIBUTOR" || sessionBlocked(s)) return;
  const jar = await cookies();
  if (value === "TW" || value === "CN") jar.set(REGION_FILTER_COOKIE, value, { path: "/", httpOnly: true, sameSite: "lax" });
  else jar.delete(REGION_FILTER_COOKIE);
}
