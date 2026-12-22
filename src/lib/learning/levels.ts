/** CEFR levels compared: is something a step above the learner, and at which level a conversation should run. */
const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"];
const rank = (level: string | null | undefined) => CEFR.indexOf((level ?? "").replace("+", ""));

/** «На ступень выше»: the content's level is above hers. Unknown levels are never marked. */
export const isLevelUp = (level: string | null | undefined, hers: string | null | undefined): boolean => rank(hers) >= 0 && rank(level) > rank(hers);

/** The tutor speaks at her level, except in a harder scenario, which runs at its own level. */
export const talkLevel = (scenario: string, hers: string | null | undefined): string => (!hers || isLevelUp(scenario, hers) ? scenario : hers);
