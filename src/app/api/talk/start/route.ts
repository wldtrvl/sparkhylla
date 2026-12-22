import { NextResponse } from "next/server";
import { z } from "zod";
import { aiFailure, parseBody } from "@/lib/api";
import { asGoals, asLang } from "@/lib/db-json";
import { talkOpenPrompt, TalkOpenSchema, type ScenarioCtx } from "@/lib/ai/prompts";
import { runTask } from "@/lib/ai/run";
import { isLevelUp, talkLevel } from "@/lib/learning/levels";
import { isOpenTalk } from "@/lib/learning/open-talk";
import { chooseOpenTheme, openThemeBrief } from "@/lib/open-talk-data";
import { getPack, packTalkGoal } from "@/lib/packs-data";
import { apiSession, isResponse, logEvent } from "@/lib/session";

const Body = z.object({ scenarioId: z.string().max(60), packId: z.string().uuid().optional(),
  /** open talk: themes offered just now («Другая тема»), and the conversation to give the new theme to */
  skipThemes: z.array(z.string().max(60)).max(40).default([]),
  changeThemeOf: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  const s = await apiSession();
  if (isResponse(s)) return s;
  const b = await parseBody(req, Body);
  if (isResponse(b)) return b;
  const { data: sc } = await s.supabase.from("scenarios").select("id,lang,level,persona,setting,goals").eq("id", b.scenarioId).eq("active", true).maybeSingle();
  if (!sc) return NextResponse.json({ error: "Сценарий не найден." }, { status: 404 });
  const lang = asLang(sc.lang);
  const hers = s.profile.levels[lang]?.speaking;
  const level = talkLevel(sc.level, hers);
  // the conversation of her active «Набор дня» gets the pack's goal (use its words)
  const pack = b.packId ? await getPack(s, b.packId) : null;
  const ofPack = pack && pack.status === "active" && pack.plan.talk?.scenarioId === sc.id ? pack : null;
  const extra = ofPack ? await packTalkGoal(s, ofPack) : null;
  const picked = isOpenTalk(sc.id) ? await chooseOpenTheme(s, lang, level, b.skipThemes, Date.now()) : null;
  const lead = picked ? await openThemeBrief(s, picked.key) : undefined;
  if (picked) logEvent(s, "decision.open_theme", { lang, level, theme: picked.key, reason: picked.reason, skipped: b.skipThemes });
  const theme = picked && lead ? { key: picked.key, title: lead.title } : undefined;
  const ctx: ScenarioCtx = { persona: sc.persona, setting: sc.setting, goals: [...asGoals(sc.goals), ...(extra ? [extra] : [])], lang, level, uiLang: s.profile.ui_lang, lead };
  try {
    const res = await runTask({ task: "talk_open", userId: s.user.id, schema: TalkOpenSchema, maxTokens: 300, temperature: 0.7, lowLatency: true, prompt: talkOpenPrompt(ctx) });
    if (picked && b.changeThemeOf) {
      // «Другая тема» before she has said anything: the same conversation gets a new theme and first line
      const { data: old } = await s.supabase.from("conversation_turns").select("id,role").eq("conversation_id", b.changeThemeOf).eq("user_id", s.user.id);
      if (old?.length === 1 && old[0].role === "tutor") {
        const [c, t] = await Promise.all([
          s.supabase.from("conversations").update({ theme: picked.key }).eq("id", b.changeThemeOf).eq("user_id", s.user.id),
          s.supabase.from("conversation_turns").update({ text: res.data.reply }).eq("id", old[0].id),
        ]);
        if (c.error ?? t.error) throw c.error ?? t.error;
        return NextResponse.json({ conversationId: b.changeThemeOf, reply: res.data.reply, theme });
      }
    }
    const { data: conv, error } = await s.supabase
      .from("conversations")
      .insert({ user_id: s.user.id, scenario_id: sc.id, lang: sc.lang, level, pack_id: ofPack?.id ?? null, extra_goals: extra ? [extra] : [], theme: picked?.key ?? null })
      .select("id")
      .single();
    if (error) throw error;
    await s.supabase.from("conversation_turns").insert({ conversation_id: conv.id, user_id: s.user.id, role: "tutor", text: res.data.reply });
    logEvent(s, "talk.start", { conversationId: conv.id, scenario: sc.id, level, variant: res.variant, packId: ofPack?.id, levelUp: isLevelUp(sc.level, hers), theme: picked?.key });
    // audio is fetched by the client (/api/tts) so the greeting shows without waiting for it
    return NextResponse.json({ conversationId: conv.id, reply: res.data.reply, theme });
  } catch (e) {
    return aiFailure(e);
  }
}
