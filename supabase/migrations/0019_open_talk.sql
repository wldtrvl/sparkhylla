-- «Собеседник выбирает тему»: an open conversation the AI leads. Its theme differs each time, so it is stored on
-- the conversation: a key from src/lib/learning/open-talk.ts, or «video:<text id>» for a video she watched.
alter table public.conversations add column if not exists theme text;

insert into public.scenarios (id, lang, level, topic, title_ru, setting, persona, goals, sort) values
 ('no-open', 'no', 'A1', 'open', 'Собеседник выбирает тему',
  'A relaxed chat over coffee between two people who like talking to each other.',
  'Ida, a curious and warm friend',
  '[{"id":"opinion","ru":"Сказать, что вы думаете"},{"id":"story","ru":"Рассказать случай или пример из жизни"},{"id":"ask","ru":"Задать вопрос собеседнику"}]', 1),
 ('en-open', 'en', 'A1', 'open', 'Собеседник выбирает тему',
  'A relaxed chat over coffee between two people who like talking to each other.',
  'Emily, a curious and warm friend',
  '[{"id":"opinion","ru":"Сказать, что вы думаете"},{"id":"story","ru":"Рассказать случай или пример из жизни"},{"id":"ask","ru":"Задать вопрос собеседнику"}]', 1)
on conflict (id) do nothing;
