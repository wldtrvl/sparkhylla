import "server-only";
import { OPEN_THEMES, pickTheme, videoIdOf } from "@/lib/learning/open-talk";
import type { Lang } from "@/lib/learning/coverage";
import type { Session } from "@/lib/session";
import { DAY_MS } from "@/lib/time";

/** Pick a theme for her next open talk in this language (see pickTheme). */
export async function chooseOpenTheme(s: Session, lang: Lang, level: string, skip: string[], now: number) {
  const [{ data: past }, { data: read }] = await Promise.all([
    s.supabase.from("conversations").select("theme").eq("user_id", s.user.id).eq("lang", lang).not("theme", "is", null).order("started_at", { ascending: false }).limit(200),
    s.supabase.from("reading_progress").select("text_id,texts!inner(kind,lang)").eq("user_id", s.user.id).eq("texts.kind", "video").eq("texts.lang", lang).gte("finished_at", new Date(now - 14 * DAY_MS).toISOString()).order("finished_at", { ascending: false }).limit(1),
  ]);
  return pickTheme({ level, skip, used: (past ?? []).map((c) => c.theme!), recentVideo: read?.[0]?.text_id ?? null });
}

/** What the AI needs to lead a theme: a title and a brief (for a video: its opening, so it knows what was said). */
export async function openThemeBrief(s: Session, theme: string): Promise<{ title: string; brief: string }> {
  const id = videoIdOf(theme);
  if (id) {
    const { data } = await s.supabase.from("texts").select("title,body").eq("id", id).maybeSingle();
    if (data?.body)
      return {
        title: `Видео «${data.title}»`,
        brief: `A video she has just watched, "${data.title}". Ask what she thought of it, whether she has been in a similar situation, and what she would do. Do not test her memory. What is said in it (start): ${data.body.slice(0, 1500)}`,
      };
  }
  const t = OPEN_THEMES.find((x) => x.key === theme) ?? OPEN_THEMES[0];
  return { title: t.title, brief: t.brief };
}
