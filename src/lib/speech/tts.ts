import "server-only";
import { createHash } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { insertLater } from "@/lib/log";
import { wavToMp3 } from "@/lib/speech/mp3";
import { adminClient } from "@/lib/supabase/admin";

type Lang = "no" | "en";

/**
 * Gemini speech. It reads everything it is given, so the text goes in without style instructions, and it has no
 * speed setting: the clip is made at normal speed and the player slows it down (see `speedInPlayer`).
 */
async function geminiTts(text: string, lang: Lang): Promise<{ mp3: Buffer; costUsd: number | null }> {
  const model = serverEnv.geminiTtsModel();
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": serverEnv.googleKey() },
    signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { languageCode: lang === "no" ? "nb-NO" : "en-US", voiceConfig: { prebuiltVoiceConfig: { voiceName: serverEnv.geminiTtsVoice() } } },
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const part = data.candidates?.[0]?.content?.parts?.find((p: { inlineData?: { data: string } }) => p.inlineData)?.inlineData;
  if (!part) throw new Error(`Gemini TTS: no audio (${data.candidates?.[0]?.finishReason ?? "empty"})`);
  const tokens = data.usageMetadata?.candidatesTokenCount;
  return { mp3: wavToMp3(Buffer.from(part.data, "base64"), part.mimeType ?? ""), costUsd: tokens ? (tokens / 1e6) * GEMINI_USD_PER_M_AUDIO : null };
}
/** Audio output tokens (25 per second); published price in December 2026. */
const GEMINI_USD_PER_M_AUDIO = 9;

/** Synthesised audio is cached in the public `tts` bucket by a hash of provider+voice+rate+text. */
async function googleTts(text: string, lang: Lang, rate: number): Promise<Buffer> {
  const name = lang === "no" ? serverEnv.ttsVoiceNo() : serverEnv.ttsVoiceEn();
  const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(serverEnv.googleTtsKey())}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: lang === "no" ? "nb-NO" : "en-US", ...(name ? { name } : { ssmlGender: "FEMALE" }) },
      audioConfig: { audioEncoding: "MP3", speakingRate: rate },
    }),
  });
  if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return Buffer.from(data.audioContent, "base64");
}

async function openaiTts(text: string, lang: Lang, rate: number): Promise<Buffer> {
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${serverEnv.openaiKey()}` },
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      voice: "alloy",
      input: text,
      speed: rate,
      instructions: lang === "no" ? "Speak natural Norwegian Bokmål (Eastern Norwegian), clearly and calmly." : "Speak clear American English, calmly.",
      response_format: "mp3",
    }),
  });
  if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

const TTS: Record<string, { available: () => boolean; run: (t: string, l: Lang, r: number) => Promise<Buffer | { mp3: Buffer; costUsd: number | null }>; perMillionChars: number | null; speedInPlayer?: boolean }> = {
  gemini: { available: () => !!serverEnv.googleKey(), run: geminiTts, perMillionChars: null, speedInPlayer: true },
  google: { available: () => !!serverEnv.googleTtsKey(), run: googleTts, perMillionChars: 4 },
  openai: { available: () => !!serverEnv.openaiKey(), run: openaiTts, perMillionChars: null },
};

/** Returns a public URL to an MP3 and the speed the player should use, or null when no TTS provider is configured (the browser voice is used then). */
export async function synthesize(text: string, lang: Lang, rate: number, userId: string | null): Promise<{ url: string; playbackRate: number } | null> {
  const said = text.replace(/\s+/g, " ").trim().slice(0, 4000);
  if (!said) return null;
  // a bare word or phrase is read as a question or cut short; a full stop makes it a calm statement
  const clean = /[\p{L}\p{N}]$/u.test(said) ? `${said}.` : said;
  const admin = adminClient();
  for (const name of serverEnv.ttsProviders()) {
    const p = TTS[name];
    if (!p?.available()) continue;
    const playbackRate = p.speedInPlayer ? rate : 1;
    const voice = name === "gemini" ? `${serverEnv.geminiTtsModel()}:${serverEnv.geminiTtsVoice()}` : lang === "no" ? serverEnv.ttsVoiceNo() : serverEnv.ttsVoiceEn();
    // accent is part of the key: English switched from British to American (easier to follow), old audio is not reused
    const accent = lang === "no" ? "nb-NO" : "en-US";
    const key = createHash("sha256").update([name, voice, accent, p.speedInPlayer ? "1" : rate.toFixed(2), clean].join("|")).digest("hex");
    const path = `${lang}/${key}.mp3`;
    const publicUrl = admin.storage.from("tts").getPublicUrl(path).data.publicUrl;
    const head = await fetch(publicUrl, { method: "HEAD" }).catch(() => null);
    if (head?.ok) {
      insertLater("speech_calls", { user_id: userId, kind: "tts", provider: name, lang, units: clean.length, cost_usd: 0, ok: true, cached: true });
      return { url: publicUrl, playbackRate };
    }
    const started = Date.now();
    try {
      const out = await p.run(clean, lang, rate);
      const { mp3, costUsd } = Buffer.isBuffer(out) ? { mp3: out, costUsd: p.perMillionChars != null ? (clean.length / 1e6) * p.perMillionChars : null } : out;
      const up = await admin.storage.from("tts").upload(path, mp3, { contentType: "audio/mpeg", upsert: true });
      if (up.error) throw new Error(up.error.message);
      insertLater("speech_calls", {
        user_id: userId, kind: "tts", provider: name, lang, units: clean.length,
        cost_usd: costUsd, latency_ms: Date.now() - started, ok: true,
      });
      return { url: publicUrl, playbackRate };
    } catch (e) {
      insertLater("speech_calls", {
        user_id: userId, kind: "tts", provider: name, lang, units: clean.length, latency_ms: Date.now() - started, ok: false,
        error: e instanceof Error ? e.message.slice(0, 400) : String(e),
      });
    }
  }
  return null;
}
