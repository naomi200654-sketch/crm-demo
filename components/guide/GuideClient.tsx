"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import XiaohuaSvg from "./XiaohuaSvg";
import Tour, { type TourStep } from "./Tour";
import XiaohuaHelper from "./XiaohuaHelper";
import { useXiaohuaVoice } from "./speech";
import { FAQ, GUIDE_TOPICS, ROLE_TABS, STAGES, type GuideRole, type GuideTopic } from "./guide-content";
import { APP_NAME } from "@/lib/constants";

const QUICK: Record<GuideRole, { title: string; body: string }[]> = {
  rep: [
    { title: "登入", body: "到 /login 用一次性密碼登入，先綁定兩步驟驗證（MFA），再改成自己的密碼。" },
    { title: "建商機", body: "在「商機看板」新增或拖曳更新商機階段。" },
    { title: "報價＋拜訪", body: "「新增報價」開單（US$ 兩位小數），拜訪後記下決議與待辦。" },
  ],
  manager: [
    { title: "登入", body: "到 /login 用一次性密碼登入，先綁定兩步驟驗證（MFA），再改成自己的密碼。" },
    { title: "看總覽", body: "「總覽」看 KPI、待審核事項與逾期提醒。" },
    { title: "審核", body: "處理代理商的報備、訂單、期初異動，以及待處長核准的特價報價。" },
  ],
  partner: [
    { title: "登入", body: "用原廠提供的專屬網址 /partner/代碼/login 登入，先綁 MFA，再改成自己的密碼。" },
    { title: "報備＋期初", body: "先「客戶報備」新客戶，再填一次「期初庫存」。" },
    { title: "下單＋POS", body: "「新增訂單」查價下單，每月「POS 回填」銷貨。" },
  ],
};

const GUIDE_TIP = "選上方你的角色，點卡片就能展開步驟；按「🔊 聽小驊說」我可以念給你聽。";

function guideTourSteps(role: GuideRole): TourStep[] {
  const steps: TourStep[] = [
    { title: "嗨！我是小驊", body: "我是業務 CRM 示範站的小幫手。這份手冊很短，我帶你 30 秒看完怎麼用。" },
    { targets: ['[data-tour="guide-tabs"]'], title: "先選你的角色", body: "業務、經理／處長、代理商看到的功能不一樣，點選你的角色，下面內容就會跟著換。" },
    { targets: ['[data-tour="guide-quick"]'], title: "三步驟快速上手", body: "第一次用照這三步做就好，其他功能之後慢慢熟悉。" },
    { targets: ['[data-tour="guide-topics"]'], title: "功能卡片", body: "每張卡片一個主題，點一下展開步驟和小提醒；也可以按「🔊 聽小驊說」。" },
  ];
  if (role !== "partner") steps.push({ targets: ['[data-tour="guide-stages"]'], title: "商機階段代碼", body: "NBO、Pending、EVB、DI、DW、PR、MP、Fail 各代表什麼，這裡一句話說明。" });
  steps.push({ targets: ['[data-tour="guide-faq"]'], title: "常見問題", body: "忘記密碼、手機換新、看不到資料……先來這裡找答案。" });
  steps.push({ targets: ['[data-tour="xiaohua"]'], title: "隨時找我", body: "右下角的我可以再帶你走一遍。登入系統後，我也會在每一頁給你小提醒！" });
  return steps;
}

function topicSpeech(t: GuideTopic): string {
  return [t.title, t.summary, ...t.steps.map((s, n) => `第${n + 1}步，${s}`), ...(t.tips ?? [])].join("。");
}

/** partnerOnly：從代理商入口進來時鎖定「代理商」角色，不顯示內部（業務／主管）頁籤與內容 */
export default function GuideClient({ initialRole, partnerOnly = false }: { initialRole: GuideRole; partnerOnly?: boolean }) {
  const [role, setRole] = useState<GuideRole>(partnerOnly ? "partner" : initialRole);
  const [touring, setTouring] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const voice = useXiaohuaVoice("zh-TW");
  const tab = ROLE_TABS.find((r) => r.id === role) ?? ROLE_TABS[0];
  const topics = useMemo(() => GUIDE_TOPICS.filter((t) => t.roles.includes(role)), [role]);
  const faqs = useMemo(() => FAQ.filter((f) => f.roles.includes(role)), [role]);
  const tourSteps = useMemo(() => guideTourSteps(role).filter((st) => !(partnerOnly && (st.targets ?? []).some((t) => t.includes("guide-tabs")))), [role, partnerOnly]);

  const stopVoice = voice.stop;
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const choose = useCallback((r: GuideRole) => {
    if (partnerOnly) return;
    setRole(r);
    stopVoice();
    const url = new URL(window.location.href);
    url.searchParams.set("role", r);
    window.history.replaceState(null, "", url.toString());
  }, [stopVoice, partnerOnly]);
  const closeTour = useCallback(() => setTouring(false), []);
  const say = voice.speak;
  const speakTopic = useCallback((t: GuideTopic) => {
    setSpeakingId(t.id);
    say(topicSpeech(t));
  }, [say]);
  // 朗讀結束就清除「哪張卡片在念」；導覽朗讀不屬於任何卡片
  useEffect(() => {
    if (!voice.speaking) setSpeakingId(null);
  }, [voice.speaking]);
  // 導覽用的 speak 必須是穩定參考，否則 Tour 的朗讀 effect 會在每次 re-render 重跑
  const tourSpeak = useCallback((text: string) => {
    setSpeakingId(null);
    say(text);
  }, [say]);
  const { supported, voiceOn, setVoiceOn, speaking, stop } = voice;
  const tourVoice = useMemo(() => ({ supported, voiceOn, setVoiceOn, speaking, stop, speak: tourSpeak }), [supported, voiceOn, setVoiceOn, speaking, stop, tourSpeak]);

  useEffect(() => {
    const onPop = () => {
      const r = new URL(window.location.href).searchParams.get("role");
      if (!partnerOnly && (r === "rep" || r === "manager" || r === "partner")) setRole(r);
      stopVoice();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [stopVoice, partnerOnly]);

  function onTabKey(e: React.KeyboardEvent, idx: number) {
    let n = idx;
    if (e.key === "ArrowRight") n = (idx + 1) % ROLE_TABS.length;
    else if (e.key === "ArrowLeft") n = (idx - 1 + ROLE_TABS.length) % ROLE_TABS.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = ROLE_TABS.length - 1;
    else return;
    e.preventDefault();
    choose(ROLE_TABS[n].id);
    tabRefs.current[n]?.focus();
  }

  const intro = `嗨！我是小驊。${tab.intro}`;

  return (
    <div className="min-h-screen bg-gradient-to-b from-cm-cloud via-white to-white text-cm-ink">
      <a href="#guide-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow">跳到主要內容</a>
      <header className="border-b border-cm-mist bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-cm-ink">{APP_NAME}・操作手冊</p>
            <p className="text-xs text-cm-slate">簡潔版・第一次使用的同仁與代理商</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {role === "partner" ? (
              <span className="hidden text-xs text-cm-slate sm:inline">代理商請用原廠提供的專屬網址登入</span>
            ) : (
              <Link href="/login" className="btn-cm min-h-10 !px-4 text-base">前往登入</Link>
            )}
          </div>
        </div>
      </header>

      <main id="guide-main" className="mx-auto max-w-5xl px-4 pb-28 pt-6">
        {/* 小驊打招呼 */}
        <section className="flex flex-col items-center gap-4 rounded-3xl border-2 border-cm-mist bg-white p-5 shadow-sm sm:flex-row sm:items-start sm:p-6" aria-labelledby="guide-hello">
          <XiaohuaSvg size={136} mood="wave" title="小驊" className={voice.speaking ? "xh-talk shrink-0" : "xh-float shrink-0"} talking={voice.speaking} />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <h1 id="guide-hello" className="text-2xl font-bold text-cm-ink sm:text-3xl">嗨！我是小驊 👋</h1>
            <p className="mt-2 text-lg leading-relaxed text-cm-slate">{tab.intro}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
              <button type="button" className="btn-cm min-h-11 !px-5 text-base" onClick={() => setTouring(true)} data-testid="guide-tour-start">▶ 跟小驊走一遍</button>
              {voice.supported && (voice.speaking && speakingId === "intro" ? (
                <button type="button" className="btn-cm-soft min-h-11 !px-4 text-base" onClick={voice.stop}>⏹ 停止朗讀</button>
              ) : (
                <button type="button" className="btn-cm-soft min-h-11 !px-4 text-base" onClick={() => { setSpeakingId("intro"); voice.speak(intro); }}>🔊 聽小驊說</button>
              ))}
              {voice.supported && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-cm-slate">
                  <input type="checkbox" className="h-5 w-5 accent-cm-blue" checked={voice.voiceOn} onChange={(e) => voice.setVoiceOn(e.target.checked)} />
                  導覽時自動朗讀
                </label>
              )}
            </div>
          </div>
        </section>

        {/* 角色頁籤 */}
        <div role="tablist" aria-label="選擇你的角色" data-tour="guide-tabs" hidden={partnerOnly} style={partnerOnly ? { display: "none" } : undefined} className="mt-6 grid grid-cols-3 gap-1.5 rounded-2xl bg-cm-bg p-1.5">
          {ROLE_TABS.map((r, idx) => (
            <button
              key={r.id}
              ref={(el) => { tabRefs.current[idx] = el; }}
              role="tab"
              type="button"
              id={`tab-${r.id}`}
              aria-selected={role === r.id}
              aria-controls="guide-panel"
              tabIndex={role === r.id ? 0 : -1}
              onClick={() => choose(r.id)}
              onKeyDown={(e) => onTabKey(e, idx)}
              className={"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cm-blue " + (role === r.id
                ? "min-h-12 rounded-xl bg-white px-2 py-2 text-base font-bold text-cm-blue shadow"
                : "min-h-12 rounded-xl px-2 py-2 text-base font-medium text-cm-slate hover:bg-white/60")}
            >
              {r.label}
              <span className="block text-[11px] font-normal text-cm-slate">{r.who}</span>
            </button>
          ))}
        </div>

        <div id="guide-panel" role="tabpanel" aria-labelledby={`tab-${role}`}>
          {/* 三步驟快速上手 */}
          <section aria-labelledby="quick-title" className="mt-6" data-tour="guide-quick">
            <h2 id="quick-title" className="text-xl font-bold text-cm-ink">三步驟快速上手</h2>
            <ol className="mt-3 grid gap-3 sm:grid-cols-3">
              {QUICK[role].map((q, n) => (
                <li key={q.title} className="flex gap-3 rounded-2xl border border-cm-line bg-white p-4 shadow-sm">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cm-blue text-lg font-bold text-white" aria-hidden="true">{n + 1}</span>
                  <div>
                    <p className="text-lg font-bold text-cm-ink">{q.title}</p>
                    <p className="mt-0.5 text-base leading-relaxed text-cm-slate">{q.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* 功能卡片 */}
          <section aria-labelledby="topics-title" className="mt-8">
            <h2 id="topics-title" className="text-xl font-bold text-cm-ink">功能說明 <span className="text-sm font-normal text-cm-slate">（點卡片展開）</span></h2>
            <div className="mt-3 grid items-start gap-3 md:grid-cols-2" data-tour="guide-topics" data-testid="guide-topics">
              {topics.map((t) => (
                <details key={t.id} id={t.id} className="group rounded-2xl border border-cm-line bg-white shadow-sm open:border-cm-sky open:ring-2 open:ring-cm-mist">
                  <summary className="flex cursor-pointer list-none items-start gap-3 rounded-2xl p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cm-blue focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                    <span className="text-2xl leading-none" aria-hidden="true">{t.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg font-bold text-cm-ink">{t.title}</span>
                      <span className="mt-0.5 block text-base text-cm-slate">{t.summary}</span>
                    </span>
                    <span className="mt-1 text-cm-muted transition group-open:rotate-180" aria-hidden="true">▾</span>
                  </summary>
                  <div className="border-t border-cm-line px-4 pb-4 pt-3">
                    <ol className="list-decimal space-y-1.5 pl-6 text-base leading-relaxed text-cm-slate">
                      {t.steps.map((s) => <li key={s}>{s}</li>)}
                    </ol>
                    {t.tips && t.tips.length > 0 && (
                      <div className="mt-3 rounded-xl bg-cm-sunlight p-3 text-[15px] leading-relaxed text-cm-sunink">
                        <p className="font-semibold">💡 小驊提醒</p>
                        <ul className="mt-1 list-disc space-y-1 pl-5">{t.tips.map((x) => <li key={x}>{x}</li>)}</ul>
                      </div>
                    )}
                    {t.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.image.src} alt={t.image.alt} loading="lazy" className="mt-3 w-full rounded-xl border border-cm-line" />
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {t.path && <code className="rounded-md bg-cm-bg px-2 py-1 text-sm text-cm-slate">{t.path}</code>}
                      {voice.supported && (voice.speaking && speakingId === t.id ? (
                        <button type="button" className="btn-cm-ghost ml-auto min-h-9 text-sm" onClick={voice.stop}>⏹ 停止朗讀</button>
                      ) : (
                        <button type="button" className="btn-cm-ghost ml-auto min-h-9 text-sm" onClick={() => speakTopic(t)}>🔊 聽小驊說</button>
                      ))}
                    </div>
                  </div>
                </details>
              ))}
            </div>
          </section>

          {/* 階段代碼 */}
          {role !== "partner" && (
            <section aria-labelledby="stages-title" className="mt-8" data-tour="guide-stages">
              <h2 id="stages-title" className="text-xl font-bold text-cm-ink">商機階段代碼一句話</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {STAGES.map((s) => (
                  <li key={s.code} className={s.code === "Fail" ? "rounded-xl border border-red-200 bg-red-50 p-3" : "rounded-xl border border-cm-line bg-white p-3"}>
                    <p className="text-base"><code className="font-bold text-cm-blue">{s.code}</code> <span className="font-semibold text-cm-ink">{s.name}</span></p>
                    <p className="mt-0.5 text-sm leading-relaxed text-cm-slate">{s.line}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-cm-slate">金額一律以 US$ 計價，單價顯示到小數點後兩位（例：US$1.25）。</p>
            </section>
          )}

          {/* 常見問題 */}
          <section aria-labelledby="faq-title" className="mt-8" data-tour="guide-faq">
            <h2 id="faq-title" className="text-xl font-bold text-cm-ink">常見問題</h2>
            <div className="mt-3 divide-y divide-cm-line rounded-2xl border border-cm-line bg-white">
              {faqs.map((f) => (
                <details key={f.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-base font-semibold text-cm-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cm-blue focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                    <span className="text-cm-blue" aria-hidden="true">Q</span>
                    <span className="flex-1">{f.q}</span>
                    <span className="text-cm-muted transition group-open:rotate-180" aria-hidden="true">▾</span>
                  </summary>
                  <p className="px-4 pb-4 pl-10 text-base leading-relaxed text-cm-slate">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>

        <p className="mt-10 text-center text-sm text-cm-slate">手冊截圖皆為虛構示範資料。找不到答案？請聯絡業務處系統管理者。</p>
      </main>

      <Tour steps={tourSteps} open={touring} onClose={closeTour} voice={tourVoice} label="跟小驊走一遍" />
      <XiaohuaHelper storageKey="xiaohua:tour:v1:guide" steps={tourSteps} tipFor={() => GUIDE_TIP} guideHref={null} autoStart={false} />
    </div>
  );
}
