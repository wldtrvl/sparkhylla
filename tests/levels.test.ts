import { describe, expect, it } from "vitest";
import { isLevelUp, talkLevel } from "@/lib/learning/levels";
import { PACK_THEMES } from "@/lib/learning/packs";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

describe("«на ступень выше»", () => {
  it("marks only what is above the learner's level", () => {
    expect(isLevelUp("B2", "B1")).toBe(true);
    expect(isLevelUp("B1", "B1")).toBe(false);
    expect(isLevelUp("A2", "B1")).toBe(false);
    expect(isLevelUp("B1", "A1")).toBe(true);
    expect(isLevelUp(null, "B1")).toBe(false);
  });
  it("runs a harder scenario at its own level and an easier one at hers", () => {
    expect(talkLevel("B2", "B1")).toBe("B2");
    expect(talkLevel("A2", "B1")).toBe("B1");
    expect(talkLevel("B1", undefined)).toBe("B1");
  });
  it("packs only point to scenarios that exist", () => {
    const dir = join(__dirname, "../supabase");
    const sql = [join(dir, "seed.sql"), ...readdirSync(join(dir, "migrations")).map((f) => join(dir, "migrations", f))].map((f) => readFileSync(f, "utf8")).join("\n");
    for (const t of PACK_THEMES) for (const id of t.scenarios) expect(sql.includes(`('${id}', '${t.lang}'`), id).toBe(true);
  });
});
