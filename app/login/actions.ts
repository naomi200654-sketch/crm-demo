"use server";

import { runLoginStep, runLogout, type FlowState } from "@/lib/authn/flow-actions";

/** 只允許站內相對路徑（避免 open redirect），且不導向代理商入口 */
function safeFrom(from: string): string | null {
  return from.startsWith("/") && !from.startsWith("//") && !from.includes("\\") && !from.startsWith("/partner") ? from : null;
}

export async function loginAction(_prev: FlowState, fd: FormData): Promise<FlowState> {
  return runLoginStep("INTERNAL", fd, { home: safeFrom(String(fd.get("from") ?? "")) ?? "/dashboard" });
}

export async function logoutAction() {
  await runLogout("INTERNAL", "/login");
}
