import { describe, expect, it } from "vitest";
import { talkOpenPrompt, tutorTurnPrompt, type ScenarioCtx } from "@/lib/ai/prompts";
import { isOpenTalk, OPEN_THEMES, openThemeTitle, pickTheme } from "@/lib/learning/open-talk";

const pick = (o: Partial<Parameters<typeof pickTheme>[0]>) => pickTheme({ level: "B1", used: [], skip: [], recentVideo: null, rand: () => 0, ...o }).key;

describe("open talk", () => {
  it("starts with a recent video, once", () => {
    expect(pick({ recentVideo: "v1" })).toBe("video:v1");
    expect(pick({ recentVideo: "v1", used: ["video:v1"] })).not.toBe("video:v1");
    expect(pick({ recentVideo: "v1", skip: ["video:v1"] })).not.toBe("video:v1");
  });
  it("prefers new themes, then the one from longest ago, and never the one just skipped", () => {
    const all = OPEN_THEMES.map((t) => t.key);
    expect(pick({ used: all.slice(1) })).toBe(all[0]);
    expect(pick({ used: all })).toBe(all.at(-1)); // newest first, so the last is the oldest
    expect(pick({ used: all, skip: [all.at(-1)!] })).toBe(all.at(-2));
  });
  it("keeps beginners on concrete themes", () => {
    for (let r = 0; r < 1; r += 0.05) expect(OPEN_THEMES.find((t) => t.key === pick({ level: "A1", rand: () => r }))?.easy).toBe(true);
  });
  it("tells the AI to lead only in open talks", () => {
    const ctx: ScenarioCtx = { persona: "Ida", setting: "coffee", goals: [], lang: "no", level: "B1", uiLang: "ru" };
    const open = { ...ctx, lead: { title: "Дружба", brief: "Friendship." } };
    expect(talkOpenPrompt(open).id).toBe("open_talk_start");
    expect(tutorTurnPrompt(open, []).system).toMatch(/YOU lead/);
    expect(tutorTurnPrompt(ctx, []).id).toBe("tutor_turn");
    expect(tutorTurnPrompt(ctx, []).system).not.toMatch(/YOU lead/);
    expect(isOpenTalk("no-open")).toBe(true);
    expect(openThemeTitle("video:x")).toMatch(/Видео/);
  });
});
