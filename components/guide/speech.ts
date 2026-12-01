"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * 小驊語音：只用瀏覽器內建 Web Speech API（speechSynthesis）。
 * 只採用作業系統「本機語音」（localService=true），不使用瀏覽器的雲端語音，
 * 因此朗讀文字不會送到任何外部或付費 TTS 服務；找不到本機中文語音時隱藏語音按鈕。
 */
export const VOICE_STORAGE_KEY = "xiaohua:voice:v1";
const VOICE_EVENT = "xiaohua-voice-change";
const SPEAK_EVENT = "xiaohua-speaking";

export type VoicePref = "zh-TW" | "zh-CN";

function synth(): SpeechSynthesis | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof window.SpeechSynthesisUtterance !== "function") return null;
  return window.speechSynthesis;
}

/** 選語音（只限本機語音）：偏好語系 → 另一個官話語音 → 港澳中文 → 任何 zh；都沒有回 null（按鈕隱藏） */
export function pickVoice(all: SpeechSynthesisVoice[], pref: VoicePref): SpeechSynthesisVoice | null {
  const voices = all.filter((x) => x.localService === true);
  const norm = (l: string) => l.replace(/_/g, "-").toLowerCase();
  // 只認官話（zh / cmn）；粵語（yue）不採用
  const isMandarin = (l: string) => /^(zh|cmn)(-|$)/.test(norm(l)) && !/^zh-yue(-|$)/.test(norm(l));
  const region = (l: string): "tw" | "cn" | "hk" | null => {
    if (!isMandarin(l)) return null;
    const t = norm(l).split("-");
    if (t.includes("hk") || t.includes("mo")) return "hk"; // 港澳多為粵語，排最後
    if (t.includes("tw") || t.includes("hant")) return "tw";
    if (t.includes("cn") || t.includes("sg") || t.includes("hans")) return "cn";
    return null;
  };
  const order: ("tw" | "cn" | "hk")[] = pref === "zh-CN" ? ["cn", "tw", "hk"] : ["tw", "cn", "hk"];
  for (const r of order) {
    const v = voices.find((x) => region(x.lang) === r);
    if (v) return v;
  }
  return voices.find((x) => isMandarin(x.lang)) ?? null;
}

export function readVoiceOn(): boolean {
  try {
    return window.localStorage.getItem(VOICE_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

/** 把畫面文字整理成好念的句子（US$ → 美金、代碼之間加停頓） */
export function speakable(text: string): string {
  return text
    .replace(/US\$\s?/g, "美金 ")
    .replace(/→/g, "，再到 ")
    .replace(/[「」『』]/g, "")
    .replace(/／/g, "或")
    .replace(/\s+/g, " ")
    .trim();
}

let currentId = 0;
/** 保留進行中的 utterance，避免 Chromium 長段朗讀時被 GC 導致 onend 不觸發 */
let activeUtterance: SpeechSynthesisUtterance | null = null;

export function useXiaohuaVoice(pref: VoicePref = "zh-TW") {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [voiceOn, setVoiceOnState] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const s = synth();
    setVoiceOnState(readVoiceOn());
    if (!s) return;
    // voiceschanged 可能重複觸發：同一個語音就沿用舊參考，避免 speak 參考變動打斷朗讀
    const load = () => {
      const next = pickVoice(s.getVoices(), pref);
      setVoice((prev) => (prev && next && prev.voiceURI === next.voiceURI && prev.name === next.name && prev.lang === next.lang ? prev : next));
    };
    load();
    s.addEventListener?.("voiceschanged", load);
    const onToggle = () => setVoiceOnState(readVoiceOn());
    const onSpeak = (e: Event) => setSpeaking(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(VOICE_EVENT, onToggle);
    window.addEventListener("storage", onToggle);
    window.addEventListener(SPEAK_EVENT, onSpeak);
    return () => {
      s.removeEventListener?.("voiceschanged", load);
      window.removeEventListener(VOICE_EVENT, onToggle);
      window.removeEventListener("storage", onToggle);
      window.removeEventListener(SPEAK_EVENT, onSpeak);
    };
  }, [pref]);

  const stop = useCallback(() => {
    const s = synth();
    currentId++;
    activeUtterance = null;
    s?.cancel();
    window.dispatchEvent(new CustomEvent(SPEAK_EVENT, { detail: false }));
  }, []);

  const speak = useCallback((text: string) => {
    const s = synth();
    if (!s || !voice) return;
    // 先換代號再 cancel：舊朗讀被取消時同步觸發的 onend 不會誤報「已停止」
    const id = ++currentId;
    activeUtterance = null;
    s.cancel();
    const u = new window.SpeechSynthesisUtterance(speakable(text));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95; // 語速適中
    u.pitch = 1.1;
    const done = () => {
      if (id !== currentId) return;
      activeUtterance = null;
      window.dispatchEvent(new CustomEvent(SPEAK_EVENT, { detail: false }));
    };
    u.onstart = () => {
      if (id === currentId) window.dispatchEvent(new CustomEvent(SPEAK_EVENT, { detail: true }));
    };
    u.onend = done;
    u.onerror = done;
    activeUtterance = u;
    s.speak(u);
  }, [voice]);

  const setVoiceOn = useCallback((on: boolean) => {
    try {
      window.localStorage.setItem(VOICE_STORAGE_KEY, on ? "on" : "off");
    } catch {
      /* 忽略 */
    }
    if (!on) stop();
    window.dispatchEvent(new Event(VOICE_EVENT));
  }, [stop]);

  // 元件卸載（換頁）時停止朗讀
  useEffect(() => () => stop(), [stop]);

  return { supported: voice !== null, voiceOn, setVoiceOn, speaking, speak, stop };
}

export type XiaohuaVoice = ReturnType<typeof useXiaohuaVoice>;
