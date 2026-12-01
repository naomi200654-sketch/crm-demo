"use client";

import { useEffect, useRef, useState } from "react";

const DEFAULT_WARN_MS = 25 * 60 * 1000;
const DEFAULT_OUT_MS = 30 * 60 * 1000;
const PING_EVERY_MS = 5 * 60 * 1000;

/**
 * 前端閒置監控：25 分鐘提示、30 分鐘自動登出。
 * 使用者在頁面內有操作時，每 5 分鐘通知伺服器更新「最後活動時間」（伺服器端 30 分鐘閒置同樣會使 session 失效）。
 */
export default function IdleGuard({ pingUrl, logout, warnMs = DEFAULT_WARN_MS, outMs = DEFAULT_OUT_MS }: { pingUrl: string; logout: () => Promise<void>; warnMs?: number; outMs?: number }) {
  // 由伺服器端 lib/security/config.ts 的生效值傳入（SESSION_IDLE_MINUTES 可調）
  const OUT_MS = outMs > 60_000 ? outMs : DEFAULT_OUT_MS;
  const WARN_MS = warnMs > 0 && warnMs < OUT_MS ? warnMs : Math.max(30_000, OUT_MS - 5 * 60 * 1000);
  // 閒置時間調短時，keep-alive 間隔一併縮短（最多 5 分鐘、最少 10 秒）
  const PING_MS = Math.min(PING_EVERY_MS, Math.max(10_000, Math.floor(OUT_MS / 3)));
  const last = useRef(Date.now());
  const lastPing = useRef(Date.now());
  const dirty = useRef(false);
  const [warn, setWarn] = useState(false);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    const mark = () => { last.current = Date.now(); dirty.current = true; };
    const ev = ["mousemove", "keydown", "click", "scroll", "touchstart"] as const;
    const warnRef = { current: false };
    // 提示出現後，只有按「繼續使用」才算活動（避免滑鼠晃動就吞掉提示）
    const onAct = () => { if (!warnRef.current) mark(); };
    ev.forEach((e) => window.addEventListener(e, onAct, { passive: true }));

    const ping = async () => {
      lastPing.current = Date.now();
      try {
        const r = await fetch(pingUrl, { method: "POST", credentials: "same-origin", cache: "no-store" });
        if (r.status === 401) await logout();
      } catch { /* 離線時略過 */ }
    };

    const t = setInterval(() => {
      const idle = Date.now() - last.current;
      warnRef.current = idle >= WARN_MS;
      if (idle >= OUT_MS) { clearInterval(t); void logout(); return; }
      setWarn(idle >= WARN_MS);
      setLeft(Math.max(0, Math.ceil((OUT_MS - idle) / 1000)));
      if (idle < WARN_MS && dirty.current && Date.now() - lastPing.current > PING_MS) { dirty.current = false; void ping(); }
    }, 1000);

    (window as unknown as { __idleStay?: () => void }).__idleStay = () => { last.current = Date.now(); warnRef.current = false; dirty.current = false; setWarn(false); void ping(); };
    return () => { clearInterval(t); ev.forEach((e) => window.removeEventListener(e, onAct)); };
  }, [pingUrl, logout, WARN_MS, OUT_MS, PING_MS]);

  if (!warn) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true" aria-label="閒置提醒">
      <div className="card w-full max-w-sm space-y-3 p-5 text-center">
        <h3 className="text-base font-semibold text-slate-800">您已閒置一段時間</h3>
        <p className="text-sm text-slate-600">為了資料安全，系統將在 <b className="tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</b> 後自動登出。</p>
        <div className="flex justify-center gap-2">
          <button className="btn-primary" onClick={() => (window as unknown as { __idleStay?: () => void }).__idleStay?.()}>繼續使用</button>
          <button className="btn-secondary" onClick={() => void logout()}>立即登出</button>
        </div>
      </div>
    </div>
  );
}
