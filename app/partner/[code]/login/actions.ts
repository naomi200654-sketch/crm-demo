"use server";

import { runLoginStep, type FlowState } from "@/lib/authn/flow-actions";
import { SLUG_RE } from "@/lib/partner/tenant";

/** 代理商登入：slug 取自 URL，登入時會驗證該帳號確實屬於此入口的代理商 */
export async function partnerLoginAction(code: string, _prev: FlowState, fd: FormData): Promise<FlowState> {
  if (!SLUG_RE.test(code)) return { step: "password", error: "入口代碼不正確" };
  return runLoginStep("PARTNER", fd, { slug: code, home: `/partner/${code}` });
}
