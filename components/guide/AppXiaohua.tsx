"use client";

import { useCallback, useMemo } from "react";
import XiaohuaHelper, { TOUR_STORAGE_PREFIX } from "./XiaohuaHelper";
import { internalTip, internalTourSteps, partnerTip, partnerTourSteps, type InternalTourRole } from "./tours";

/** 內部 App 用（Shell 內）：依角色決定導覽步驟 */
export function InternalXiaohua({ userId, role, region }: { userId: string; role: InternalTourRole; region?: string }) {
  const steps = useMemo(() => internalTourSteps(role), [role]);
  return (
    <XiaohuaHelper
      storageKey={`${TOUR_STORAGE_PREFIX}internal:${userId}`}
      steps={steps}
      tipFor={internalTip}
      guideHref={role === "rep" ? "/guide?role=rep" : "/guide?role=manager"}
      voicePref={region === "CN" ? "zh-CN" : "zh-TW"}
    />
  );
}

/** 代理商入口用（PartnerShell 內）；尚未改密碼時不自動導覽 */
export function PartnerXiaohua({ code, userKey, autoStart }: { code: string; userKey: string; autoStart: boolean }) {
  const steps = useMemo(() => partnerTourSteps(code), [code]);
  const tipFor = useCallback((p: string) => partnerTip(p, code), [code]);
  return (
    <XiaohuaHelper
      storageKey={`${TOUR_STORAGE_PREFIX}partner:${code}:${userKey}`}
      steps={steps}
      tipFor={tipFor}
      guideHref="/guide?role=partner&view=partner"
      autoStart={autoStart}
    />
  );
}
