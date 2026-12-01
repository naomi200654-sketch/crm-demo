"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import XiaohuaSvg from "./XiaohuaSvg";
import type { XiaohuaVoice } from "./speech";

export type TourStep = {
  /** 依序嘗試的 CSS 選擇器；取第一個「看得見」的元素。都找不到時氣泡置中。 */
  targets?: string[];
  title: string;
  body: string;
};

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;

function visibleRect(el: Element): Rect | null {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  const st = window.getComputedStyle(el);
  if (st.visibility === "hidden" || st.display === "none") return null;
  // 被收合在畫面外（例如手機版側邊欄）視為看不見
  if (r.right <= 0 || r.left >= window.innerWidth) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

function findTarget(step: TourStep | undefined): Element | null {
  if (!step?.targets) return null;
  for (const sel of step.targets) {
    for (const el of Array.from(document.querySelectorAll(sel))) {
      if (visibleRect(el)) return el;
    }
  }
  return null;
}

/**
 * 小驊氣泡導覽：自寫、無外部套件。
 * - 依步驟聚光標示實際畫面元素；找不到（例如手機版選單收合）時改為置中說明。
 * - 鍵盤：Esc 關閉、← → 換步、Tab 在氣泡內循環。
 */
export default function Tour({ steps, open, onClose, label = "小驊導覽", voice }: {
  steps: TourStep[];
  /** 小驊語音（瀏覽器內建 speechSynthesis）；不支援時不顯示按鈕 */
  voice?: XiaohuaVoice;
  open: boolean;
  onClose: (completed: boolean) => void;
  label?: string;
}) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [viaMenu, setViaMenu] = useState(false);
  const [vw, setVw] = useState(1024);
  const [vh, setVh] = useState(768);
  const boxRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const lastFocus = useRef<Element | null>(null);
  const bodyId = useId();
  // 導覽開啟中步驟數變少（例如切換角色）時夾回範圍內
  useEffect(() => {
    if (open && steps.length > 0 && i > steps.length - 1) setI(steps.length - 1);
  }, [open, i, steps.length]);
  const idx = Math.min(i, Math.max(0, steps.length - 1));
  const step = steps[idx];
  const last = idx >= steps.length - 1;

  // 開啟時記住原焦點、從第一步開始；關閉時還原焦點
  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement;
    return () => {
      // 關閉時重置，下次一定從第一步開始，也不會閃現舊的聚光框
      setI(0);
      setRect(null);
      setViaMenu(false);
      const el = lastFocus.current as HTMLElement | null;
      if (el && el.isConnected && typeof el.focus === "function") el.focus();
    };
  }, [open]);

  const measure = useCallback(() => {
    setVw(window.innerWidth);
    setVh(window.innerHeight);
    const el = findTarget(steps[idx]);
    setRect(el ? visibleRect(el) : null);
    // 手機版選單收合時改指向 ☰ 按鈕，並提示先打開選單
    setViaMenu(Boolean(el && el.getAttribute("data-tour") === "menu" && steps[idx]?.targets?.[0] !== '[data-tour="menu"]'));
  }, [steps, idx]);

  useEffect(() => {
    if (!open) return;
    const el = findTarget(steps[idx]);
    if (el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    measure();
    const t = window.setTimeout(measure, 250); // 捲動後再量一次
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, idx, steps, measure]);

  useEffect(() => {
    if (open) primaryRef.current?.focus();
  }, [open, idx]);

  // 語音開關開啟時，每一步自動朗讀；關閉導覽即停止
  const say = voice?.speak;
  const hush = voice?.stop;
  const autoSay = Boolean(voice?.voiceOn && voice?.supported);
  useEffect(() => {
    if (!open || !say) return;
    const cur = steps[idx];
    if (!cur) return;
    if (autoSay) say(`${cur.title}。${cur.body}`);
    else hush?.(); // 手動朗讀中換步：停止上一步
  }, [open, idx, autoSay, say, hush, steps]);
  useEffect(() => {
    if (!open && hush) hush();
  }, [open, hush]);

  const next = useCallback(() => {
    if (last) onClose(true);
    else setI((n) => Math.min(n + 1, steps.length - 1));
  }, [last, onClose, steps.length]);
  const prev = useCallback(() => setI((n) => Math.max(n - 1, 0)), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose(false);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      } else if (e.key === "Tab" && boxRef.current) {
        const f = Array.from(boxRef.current.querySelectorAll<HTMLElement>("button, a[href], input"));
        if (f.length === 0) return;
        const first = f[0];
        const lastEl = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          first.focus();
        } else if (!boxRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, next, prev, onClose]);

  if (!open || !step) return null;

  // 氣泡位置：手機（<640）一律貼底；桌機優先放在目標右側，其次下方／上方；無目標置中
  const W = Math.min(340, vw - 24);
  const H = 330; // 氣泡估計高度（含語音列）；另以 max-h 防止超出視窗
  const mobile = vw < 640;
  let style: React.CSSProperties;
  if (mobile) {
    // 目標在下半部（例如右下角小驊）時氣泡改貼頂部，避免蓋住目標
    style = rect && rect.top > vh / 2 ? { left: 12, right: 12, top: 12 } : { left: 12, right: 12, bottom: 12 };
  } else if (!rect) {
    style = { left: Math.max(12, (vw - W) / 2), top: Math.max(12, vh / 2 - H / 2), width: W };
  } else if (rect.left + rect.width + PAD + 16 + W < vw) {
    style = { left: rect.left + rect.width + PAD + 14, top: Math.max(12, Math.min(rect.top - 8, vh - H - 12)), width: W };
  } else if (rect.top + rect.height + H + 24 < vh) {
    style = { left: Math.min(Math.max(12, rect.left), vw - W - 12), top: rect.top + rect.height + PAD + 12, width: W };
  } else {
    style = { left: Math.min(Math.max(12, rect.left + rect.width - W), vw - W - 12), top: Math.max(12, rect.top - PAD - H - 8), width: W };
  }

  return (
    <div className="fixed inset-0 z-[60] print:hidden" data-testid="xiaohua-tour">
      {/* 遮罩：點遮罩不關閉，避免誤觸；有目標時用聚光框 */}
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl ring-4 ring-cm-sun transition-all duration-200 motion-reduce:transition-none"
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(48, 48, 48, 0.55)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-cm-ink/55" />
      )}
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-describedby={bodyId}
        className="fixed max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl border-2 border-cm-mist bg-white p-4 shadow-2xl"
        style={style}
      >
        <div className="flex items-start gap-3">
          <XiaohuaSvg size={52} mood={idx === 0 ? "wave" : last ? "happy" : "think"} className={voice?.speaking ? "xh-talk shrink-0" : "shrink-0"} talking={voice?.speaking} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-cm-blue">小驊 · 第 {idx + 1} / {steps.length} 步</p>
            <h2 className="mt-0.5 text-lg font-bold leading-snug text-cm-ink">{step.title}</h2>
            <p id={bodyId} className="mt-1 text-base leading-relaxed text-cm-slate">{step.body}</p>
            {viaMenu && <p className="mt-1 text-sm font-medium text-cm-blue">👆 手機版：先點左上角 ☰ 打開選單，就能找到「{step.title.replace(/^\d+\.\s*/, "")}」。</p>}
          </div>
        </div>
        <div className="mt-2 flex justify-center gap-1.5" aria-hidden="true">
          {steps.map((_, n) => (
            <span key={n} className={n === idx ? "h-1.5 w-5 rounded-full bg-cm-blue" : "h-1.5 w-1.5 rounded-full bg-cm-mist"} />
          ))}
        </div>
        {voice?.supported && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {voice.speaking ? (
              <button type="button" className="btn-cm-soft min-h-9 !px-3 text-sm" onClick={voice.stop}>⏹ 停止朗讀</button>
            ) : (
              <button type="button" className="btn-cm-soft min-h-9 !px-3 text-sm" onClick={() => voice.speak(`${step.title}。${step.body}`)}>🔊 聽小驊說</button>
            )}
            <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-xs text-cm-slate">
              <input type="checkbox" className="h-4 w-4 accent-cm-blue" checked={voice.voiceOn} onChange={(e) => voice.setVoiceOn(e.target.checked)} />
              自動朗讀
            </label>
          </div>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className="btn-cm-ghost !px-2 text-sm" onClick={() => onClose(false)}>跳過</button>
          <div className="ml-auto flex gap-2">
            {idx > 0 && <button type="button" className="btn-cm-soft min-h-10 !px-3 text-base" onClick={prev}>上一步</button>}
            <button ref={primaryRef} type="button" className="btn-cm min-h-10 !px-4 text-base" onClick={next}>
              {last ? "完成" : "下一步"}
            </button>
          </div>
        </div>
        <p className="mt-2 hidden text-center text-[11px] text-cm-muted sm:block">鍵盤：← → 換步・Esc 關閉</p>
      </div>
    </div>
  );
}
