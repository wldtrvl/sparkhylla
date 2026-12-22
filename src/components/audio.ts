"use client";
/** Playback (server TTS with browser-voice fallback) and microphone recording helpers. */
import { useCallback, useRef, useState } from "react";
import { pickVoice, serverChunks, speechChunks } from "@/lib/voice";
import { track } from "./tracker";

// browsers load their voice list lazily: ask early so the first «Слушать» already has a good voice
if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.getVoices();

let current: HTMLAudioElement | null = null;
// Bumped by stopAudio(): a playback started earlier sees the change and ends quietly.
let generation = 0;

function browserSpeak(text: string, lang: "no" | "en", rate: number, onEnd?: () => void) {
  if (!("speechSynthesis" in window)) return onEnd?.();
  speechSynthesis.cancel();
  const v = pickVoice(speechSynthesis.getVoices(), lang);
  // no voice for the language: the browser reads with its default (often English) voice; worth knowing
  if (!v && speechSynthesis.getVoices().length) track("speech.no_voice", { lang });
  const parts = speechChunks(text);
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    onEnd?.();
  };
  if (!parts.length) return finish();
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = lang === "no" ? "nb-NO" : "en-US"; // American English: clearer for her than British
    u.rate = rate;
    if (v) u.voice = v;
    u.onend = () => i === parts.length - 1 && finish();
    u.onerror = finish;
    speechSynthesis.speak(u);
  });
}

export function stopAudio() {
  generation++;
  current?.pause();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

/** Server audio for a piece of text (kept per page view, so prefetching the next paragraph is free later). */
type Clip = { url: string; playbackRate?: number };
const clips = new Map<string, Promise<Clip | null>>();
function clip(text: string, lang: "no" | "en", rate?: number): Promise<Clip | null> {
  const key = `${lang}|${rate ?? ""}|${text}`;
  let p = clips.get(key);
  if (!p) {
    p = fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, lang, rate }) })
      .then((r) => r.json())
      .then((d) => (d.url ? (d as Clip) : null))
      .catch(() => null);
    clips.set(key, p);
    void p.then((c) => c || clips.delete(key)); // a failure is not remembered
  }
  return p;
}

/** Fetch the audio of a text ahead of time, in the same pieces speakToEnd() will play. */
export function prefetchSpeech(text: string, lang: "no" | "en", rate?: number) {
  for (const part of serverChunks(text)) void clip(part, lang, rate);
}

// One player for everything: phones only let a page start sound after a wait if that same element was already
// started by a tap, so the first tap plays a moment of silence on it.
let player: HTMLAudioElement | null = null;
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";
if (typeof window !== "undefined") {
  const unlock = () => {
    if (player) return;
    player = new Audio(SILENCE);
    player.play().catch(() => {});
  };
  window.addEventListener("pointerup", unlock, { once: true, capture: true });
  window.addEventListener("keyup", unlock, { once: true, capture: true });
}

/** Play one clip to its end: "ended", "stopped" (stopAudio) or "failed". */
function playClip(c: Clip, gen: number): Promise<"ended" | "stopped" | "failed"> {
  return new Promise((resolve) => {
    const a = (current = player ??= new Audio());
    a.onended = () => resolve("ended");
    a.onpause = () => gen !== generation && resolve("stopped");
    a.onerror = () => resolve(gen === generation ? "failed" : "stopped");
    a.src = c.url;
    a.defaultPlaybackRate = a.playbackRate = c.playbackRate ?? 1;
    a.play().catch(() => resolve(gen === generation ? "failed" : "stopped"));
  });
}

/** How long to wait for a piece of server audio before the browser's voice takes over. */
const WAIT_MS = 12_000;

/** Say a text with the server's voice; fall back to the browser's. */
export async function speak(text: string, lang: "no" | "en", opts: { rate?: number } = {}) {
  void speakToEnd(text, lang, opts);
}

/**
 * Like speak(), but resolves when the audio has finished: true, or false when it was stopped.
 * All pieces are requested at once and played in order, so the first sentence starts while the rest is made.
 */
export async function speakToEnd(text: string, lang: "no" | "en", opts: { rate?: number } = {}): Promise<boolean> {
  stopAudio();
  const gen = generation;
  const parts = serverChunks(text);
  const loading = parts.map((part) => clip(part, lang, opts.rate));
  const askedAt = Date.now();
  for (let i = 0; i < parts.length; i++) {
    const c = await Promise.race([loading[i], new Promise<null>((r) => setTimeout(() => r(null), Math.max(1000, WAIT_MS - (Date.now() - askedAt))))]);
    if (gen !== generation) return false;
    const how = c ? await playClip(c, gen) : "failed";
    if (how === "stopped" || gen !== generation) return false;
    if (how === "failed") {
      // the rest in the browser's voice
      track("speech.fallback", { lang, reason: c ? "play" : "no_audio", part: i, parts: parts.length });
      return new Promise((resolve) => browserSpeak(parts.slice(i).join(" "), lang, opts.rate ?? 0.9, () => resolve(gen === generation)));
    }
    if (i === 0) track("speech.play", { lang, parts: parts.length, ms: Date.now() - askedAt });
  }
  return true;
}

export interface Recording {
  blob: Blob;
  durationMs: number;
}

/** Push-to-talk recorder. start() asks for the microphone the first time. level (0–1) and seconds show it is listening. */
export function useRecorder() {
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const meter = useRef<{ ctx: AudioContext; raf: number; timer: ReturnType<typeof setInterval> } | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);

  const stopMeter = useCallback(() => {
    if (!meter.current) return;
    cancelAnimationFrame(meter.current.raf);
    clearInterval(meter.current.timer);
    meter.current.ctx.close().catch(() => {});
    meter.current = null;
    setLevel(0);
  }, []);

  const startMeter = useCallback((stream: MediaStream) => {
    try {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      let last = 0;
      const tick = (t: number) => {
        if (!meter.current) return;
        if (t - last > 80) {
          last = t;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += ((v - 128) / 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4)); // speech sits around 0.05–0.25 RMS
        }
        meter.current.raf = requestAnimationFrame(tick);
      };
      setSeconds(0);
      meter.current = { ctx, raf: requestAnimationFrame(tick), timer: setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 250) };
    } catch {
      /* no meter in this browser: recording still works */
    }
  }, []);

  const start = useCallback(async () => {
    setError(null);
    stopAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.start();
      rec.current = r;
      startedAt.current = Date.now();
      startMeter(stream);
      setRecording(true);
    } catch {
      setError("Нет доступа к микрофону. Разрешите его в настройках браузера (значок замка рядом с адресом).");
    }
  }, [startMeter]);

  const stop = useCallback(
    () =>
      new Promise<Recording | null>((resolve) => {
        const r = rec.current;
        if (!r || r.state === "inactive") return resolve(null);
        stopMeter();
        r.onstop = () => {
          r.stream.getTracks().forEach((t) => t.stop());
          setRecording(false);
          const durationMs = Date.now() - startedAt.current;
          const blob = new Blob(chunks.current, { type: r.mimeType || "audio/webm" });
          resolve(durationMs < 400 || blob.size < 1000 ? null : { blob, durationMs });
        };
        r.stop();
      }),
    [stopMeter],
  );

  return { start, stop, recording, error, level, seconds };
}

export async function sendForTranscript(rec: Recording, lang: "no" | "en", purpose: string): Promise<string> {
  return (await transcribeRecording(rec, lang, purpose)).text;
}

/** Speech to text on the server; also says which provider recognised it (for the conversation log). */
export async function transcribeRecording(rec: Recording, lang: "no" | "en", purpose: string): Promise<{ text: string; provider: string }> {
  const fd = new FormData();
  fd.append("audio", rec.blob, "speech");
  fd.append("lang", lang);
  fd.append("durationMs", String(rec.durationMs));
  fd.append("purpose", purpose);
  const r = await fetch("/api/stt", { method: "POST", body: fd });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? "Ошибка распознавания");
  return { text: data.text as string, provider: (data.provider as string) ?? "server" };
}
