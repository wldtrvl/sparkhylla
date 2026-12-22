import "server-only";
import type { ScenarioCtx } from "@/lib/ai/prompts";
import { asGoals, asLang, asNotes } from "@/lib/db-json";
import { openThemeBrief } from "@/lib/open-talk-data";
import type { Session } from "@/lib/session";

export interface ConversationRow {
  id: string;
  user_id: string;
  scenario_id: string;
  lang: "no" | "en";
  level: string;
  goals_done: string[];
  ended_at: string | null;
}

export async function loadConversation(s: Session, id: string) {
  const [{ data: conv }, { data: turns }] = await Promise.all([
    s.supabase.from("conversations").select("id,user_id,scenario_id,lang,level,goals_done,ended_at,extra_goals,theme").eq("id", id).eq("user_id", s.user.id).maybeSingle(),
    s.supabase.from("conversation_turns").select("role,text,notes").eq("conversation_id", id).order("id"),
  ]);
  if (!conv?.scenario_id) return null;
  const { data: sc } = await s.supabase.from("scenarios").select("persona,setting,goals").eq("id", conv.scenario_id).maybeSingle();
  if (!sc) return null;
  const ctx: ScenarioCtx = {
    persona: sc.persona,
    setting: sc.setting,
    // a «Набор дня» conversation adds its own goal (use words from the pack)
    goals: [...asGoals(sc.goals), ...asGoals(conv.extra_goals)],
    lang: asLang(conv.lang),
    level: conv.level,
    uiLang: s.profile.ui_lang,
    ...(conv.theme ? { lead: await openThemeBrief(s, conv.theme) } : {}),
  };
  const history = (turns ?? []).map((t) => ({ role: t.role as "tutor" | "learner", text: t.text as string }));
  const notes = (turns ?? []).flatMap((t) => asNotes(t.notes));
  return { conv: { ...conv, lang: asLang(conv.lang) } as ConversationRow, scenario: sc, ctx, history, notes };
}
