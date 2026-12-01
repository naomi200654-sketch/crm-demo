"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BookOpen, PlayCircle, X } from "lucide-react";
import XiaohuaSvg from "./XiaohuaSvg";
import Tour, { type TourStep } from "./Tour";
import { useXiaohuaVoice, type VoicePref } from "./speech";

export const TOUR_STORAGE_PREFIX = "xiaohua:tour:v1:";

function readDone(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "done";
  } catch {
    return true; // 無法使用 localStorage（隱私模式等）時不自動跳出，避免每頁都打擾
  }
}
function writeDone(key: string) {
  try {
    window.localStorage.setItem(key, "done");
  } catch {
    /* 忽略 */
  }
}

/**
 * 右下角懸浮的「小驊」：
 * - 首次登入（localStorage 未記錄）自動跳出氣泡導覽；可跳過、可隨時重看。
 * - 點小驊開啟小面板：本頁一句話提醒、重看導覽、打開操作手冊。
 */
export default function XiaohuaHelper({ storageKey, steps, tipFor, guideHref, autoStart = true, voicePref = "zh-TW" }: {
  /** 每位使用者／角色一組，例：xiaohua:tour:v1:internal:<userId> */
  storageKey: string;
  steps: TourStep[];
  tipFor: (pathname: string) => string | null;
  /** null：已在手冊頁，不顯示「打開操作手冊」 */
  guideHref: string | null;
  autoStart?: boolean;
  /** 大陸區使用者優先 zh-CN 語音 */
  voicePref?: VoicePref;
}) {
  const pathname = usePathname() ?? "";
  const [touring, setTouring] = useState(false);
  const [panel, setPanel] = useState(false);
  const panelId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tip = tipFor(pathname);
  const voice = useXiaohuaVoice(voicePref);
  const tipText = tip ?? "不確定從哪裡開始？可以重看導覽，或打開操作手冊找你的角色。";
  // 手機版下單頁底部有固定的「送出訂單」列，小驊往上移避免擋住
  const lift = /\/orders\/new$/.test(pathname);

  useEffect(() => {
    if (!autoStart || readDone(storageKey)) return;
    const t = window.setTimeout(() => {
      setPanel(false);
      setTouring(true);
    }, 700);
    return () => window.clearTimeout(t);
  }, [autoStart, storageKey]);

  // 換頁時收起面板、停止朗讀
  const stopVoice = voice.stop;
  useEffect(() => {
    setPanel(false);
    stopVoice();
  }, [pathname, stopVoice]);

  const ownSpeech = useRef(false); // 只停止「面板自己」開始的朗讀，不打斷手冊卡片的朗讀
  useEffect(() => {
    if (!voice.speaking) ownSpeech.current = false;
  }, [voice.speaking]);
  const closePanel = useCallback((refocus: boolean) => {
    setPanel(false);
    if (ownSpeech.current) stopVoice();
    ownSpeech.current = false;
    if (refocus) btnRef.current?.focus();
  }, [stopVoice]);

  useEffect(() => {
    if (!panel) return;
    panelRef.current?.querySelector<HTMLElement>("button, a[href]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePanel(true);
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !btnRef.current?.contains(t)) closePanel(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [panel, closePanel]);


  const closeTour = useCallback(() => {
    writeDone(storageKey);
    setTouring(false);
  }, [storageKey]);

  return (
    <>
      <div className={`pointer-events-none fixed right-3 z-[25] flex flex-col items-end gap-2 print:hidden sm:right-5 ${lift ? "bottom-36 md:bottom-5" : "bottom-3 sm:bottom-5"}`}>
        {panel && (
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="小驊小幫手"
            className="pointer-events-auto w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border-2 border-cm-mist bg-white p-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-base font-bold text-cm-ink">嗨，我是小驊 👋</p>
              <button type="button" className="btn-cm-ghost !p-1" onClick={() => closePanel(true)} aria-label="關閉小驊面板">
                <X size={18} />
              </button>
            </div>
            <p className="mt-1 text-xs font-medium text-cm-blue">這一頁的小提醒</p>
            <p className="mt-0.5 text-[15px] leading-relaxed text-cm-slate" data-testid="xiaohua-tip">
              {tipText}
            </p>
            {voice.supported && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {voice.speaking ? (
                  <button type="button" className="btn-cm-soft min-h-9 !px-3 text-sm" onClick={voice.stop}>⏹ 停止朗讀</button>
                ) : (
                  <button type="button" className="btn-cm-soft min-h-9 !px-3 text-sm" onClick={() => { ownSpeech.current = true; voice.speak(tipText); }}>🔊 聽小驊說</button>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={voice.voiceOn}
                  onClick={() => voice.setVoiceOn(!voice.voiceOn)}
                  className="ml-auto inline-flex items-center gap-2 rounded-full px-1 py-1 text-xs text-cm-slate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cm-sky"
                >
                  <span aria-hidden="true" className={voice.voiceOn ? "relative h-5 w-9 rounded-full bg-cm-blue transition" : "relative h-5 w-9 rounded-full bg-cm-mist transition"}>
                    <span className={voice.voiceOn ? "absolute left-[18px] top-0.5 h-4 w-4 rounded-full bg-white transition-all" : "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-all"} />
                  </span>
                  語音導覽{voice.voiceOn ? "開" : "關"}
                </button>
              </div>
            )}
            <div className="mt-3 grid gap-2">
              <button type="button" className="btn-cm min-h-10 justify-start text-base" onClick={() => { btnRef.current?.focus(); setPanel(false); setTouring(true); }}>
                <PlayCircle size={18} /> 重看導覽
              </button>
              {guideHref && (
                <a href={guideHref} target="_blank" rel="noopener noreferrer" className="btn-cm-soft min-h-10 justify-start text-base">
                  <BookOpen size={18} /> 打開操作手冊
                </a>
              )}
            </div>
          </div>
        )}
        <button
          ref={btnRef}
          type="button"
          data-tour="xiaohua"
          onClick={() => (panel ? closePanel(false) : setPanel(true))}
          aria-expanded={panel}
          aria-controls={panel ? panelId : undefined}
          aria-label="小驊小幫手：本頁提醒、重看導覽、操作手冊"
          title="小驊小幫手"
          className="pointer-events-auto rounded-full bg-white p-1 shadow-lg ring-2 ring-cm-mist transition hover:-translate-y-0.5 hover:ring-cm-sky focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cm-blue"
        >
          <XiaohuaSvg size={52} mood={panel ? "wave" : "happy"} className={voice.speaking ? "xh-talk" : undefined} talking={voice.speaking} />
        </button>
      </div>
      <Tour steps={steps} open={touring} onClose={closeTour} voice={voice} />
    </>
  );
}
