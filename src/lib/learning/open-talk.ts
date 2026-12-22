/**
 * «Собеседник выбирает тему»: themes for the conversation the AI leads, and how one is picked. A theme key is
 * stored in conversations.theme; «video:<text id>» is a chat about a video she watched (src/lib/open-talk-data.ts).
 */
export interface OpenTheme {
  key: string;
  title: string;
  /** for the AI: what to talk about, with a few angles to move on to */
  brief: string;
  /** concrete enough for A1–A2 */
  easy?: boolean;
}

export const OPEN_THEMES: OpenTheme[] = [
  { key: "morning", title: "Ваше утро", easy: true, brief: "Mornings: when she gets up, coffee or tea, a good and a bad morning, weekdays and weekends." },
  { key: "food", title: "Любимая еда", easy: true, brief: "Food: a favourite dish, who cooked it first for her, a Norwegian dish she likes or cannot stand, cooking for guests." },
  { key: "weekend", title: "Идеальные выходные", easy: true, brief: "A perfect weekend: at home or out, alone or with people, last weekend, plans for the next one." },
  { key: "home", title: "Дом и любимое место", easy: true, brief: "Her home: a favourite corner, an object with a story, what makes a place feel like home." },
  { key: "weather", title: "Погода и время года", easy: true, brief: "Seasons: a favourite season, dark winters and light summers in Norway, clothes, what she does when it rains." },
  { key: "animals", title: "Животные", easy: true, brief: "Animals: pets in her life, cats or dogs, a funny animal story, wild animals she has seen in Norway." },
  { key: "family_day", title: "Праздники в семье", easy: true, brief: "Celebrations: a favourite holiday, food and traditions, presents, how Norwegians celebrate." },
  { key: "shopping", title: "Покупки", easy: true, brief: "Shopping: what she likes to buy, a good and a silly purchase, shops or internet, prices." },
  { key: "music", title: "Музыка", easy: true, brief: "Music: songs she loves, a song tied to a memory, concerts, singing at home." },
  { key: "travel", title: "Поездка, которую помните", easy: true, brief: "Travel: a trip she remembers, something that went wrong, a place she dreams of." },
  { key: "first_job", title: "Первая работа", brief: "Work: her first job, the best and the worst boss, what a good workplace is, what she would do if money did not matter." },
  { key: "habits", title: "Привычки", brief: "Habits: one she is proud of, one she would like to drop, how she tried to change something." },
  { key: "friendship", title: "Дружба", brief: "Friendship: how she met a close friend, making friends as an adult, whether it is hard to get to know Norwegians." },
  { key: "phone", title: "Жизнь с телефоном", brief: "Phones: how much she uses hers, what she would miss without it, family chats, a day without internet." },
  { key: "norwegian_ways", title: "Странные норвежские привычки", brief: "Norwegian habits that surprised her: matpakke, silence on the bus, planning weeks ahead, hiking in the rain; which ones she has picked up." },
  { key: "childhood", title: "Игры детства", brief: "Childhood games and toys, what children did outdoors, how childhood differs today. Keep it light." },
  { key: "learning", title: "Учиться взрослым", brief: "Learning as an adult: languages, what helps, an embarrassing or funny language mistake, something new she wants to learn." },
  { key: "money", title: "Деньги и счастье", brief: "Money and happiness: what is worth paying for, saving or spending, what she would do with a sudden extra sum." },
  { key: "advice", title: "Лучший совет", brief: "Advice: the best she ever got, the worst, what she would tell her younger self." },
  { key: "city", title: "Город или природа", brief: "City or nature: where she feels best, a walk she loves, what her town lacks." },
  { key: "kindness", title: "Доброта незнакомцев", brief: "Kindness: a stranger who helped her, a time she helped someone, whether people help each other enough." },
  { key: "ageing", title: "Возраст", brief: "Age: what gets better with the years, what young people do not understand, people she admires." },
  { key: "robots", title: "Роботы и помощники", brief: "Technology and care: would she let a robot help at home or look after old people, what only humans can do." },
  { key: "future", title: "Через пять лет", brief: "The future: what she hopes life looks like in five years, one small step this month." },
];

export const isOpenTalk = (scenarioId: string | null | undefined) => !!scenarioId?.endsWith("-open");
export const videoIdOf = (theme: string) => (theme.startsWith("video:") ? theme.slice(6) : null);
export const openThemeTitle = (theme: string) => (videoIdOf(theme) ? "Видео, которое вы посмотрели" : (OPEN_THEMES.find((t) => t.key === theme)?.title ?? "Разговор"));

/**
 * The next theme: a video she watched recently and has not talked about; then a theme she has not had, then the one
 * she had longest ago. `used`: theme keys of her earlier open talks, newest first. `skip`: offered just now.
 */
export function pickTheme(o: { level: string; used: string[]; skip: string[]; recentVideo: string | null; rand?: () => number }): { key: string; reason: string } {
  const video = o.recentVideo ? `video:${o.recentVideo}` : null;
  if (video && !o.used.includes(video) && !o.skip.includes(video)) return { key: video, reason: "a video she finished recently and has not talked about" };
  const fits = OPEN_THEMES.filter((t) => t.easy || !/^A/.test(o.level));
  const pool = fits.filter((t) => !o.skip.includes(t.key));
  const from = pool.length ? pool : fits;
  const fresh = from.filter((t) => !o.used.includes(t.key));
  if (fresh.length) return { key: fresh[Math.floor((o.rand ?? Math.random)() * fresh.length)].key, reason: "a theme she has not had yet" };
  return { key: [...from].sort((a, b) => o.used.indexOf(b.key) - o.used.indexOf(a.key))[0].key, reason: "the theme she had longest ago" };
}
