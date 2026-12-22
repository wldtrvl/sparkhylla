@AGENTS.md

# Språkhylla: guide for Claude Code

A home language library for two learners, a mother (51) and her daughter: Ukrainian/Russian speakers living in Norway, learning Norwegian (B1→B2) and English (A1–A2). Each has her own account and progress; levels live in her profile, not in code or prompts. The UI is Russian. The son is the coach of both (`coach_links`) and analyses the data. Read `README.md` for features, setup and costs.

## Commands

```bash
npm run dev         # http://localhost:3000 (needs .env.local, copy from .env.example)
npm run typecheck   # next typegen && tsc --noEmit; run after deleting .next too
npm test            # vitest: learning, ai, import, routes, sql (all migrations run in PGlite)
npm run e2e         # Playwright smoke at 1280 px and phone size; local only (dev sign-in, real Supabase from .env.local)
npm run db:migrate  # status; -- --apply runs pending migrations on SUPABASE_DB_URL (production!), refuses data-deleting ones
npm run db:types    # regenerate src/lib/supabase/database.types.ts from the migrations (Docker); CI fails if it is stale
npm run lint
npm run eval        # offline model comparison → eval-results/*.md (needs AI keys)
npm run import:gutenberg -- <id> <lang> "<title>" "<author>" <year> <kind> "<note in Russian>"
npm run import:text -- <file.txt> <lang> "<title>" "<author>" "<year>" "<source url>" "<license>" <kind>
npm run vocab:build # (re)build text_vocab for in-app books; needed after editing a body by hand
npm run import:ndla -- [--topics=helse,mat] [--per=20] [--save]   # Norwegian videos from NDLA: CC-licensed, with bokmål subtitles (never «Opphavsrett»)
npm run import:voa-video -- [--series=6324] [--per=30] [--save]   # English VOA videos (public domain): the soundtrack is cut at pauses (ffmpeg) and each piece transcribed by Gemini, so paragraph times are measured
npm run wordmap:build -- <no|en> [--step=lemma|tag|link] [--limit=N]   # «Карта слов»: frequency list up to B2 → word_map (AI, resumable, ~$2–3 per language)
npm run updates:add -- <feature|content|fix> "<title>" "<text>" [/link]   # post to «Что нового» after a user-visible change ships
```

Before every commit: `npm run typecheck && npm test && npm run lint`. After a migration also `npm run db:types`. CI (.github/workflows/ci.yml) runs the same on every push.

## Where things live

- `src/app/(app)/`: signed-in pages (desk, library, read/[id], words, talk, grammar, coach, settings). `src/app/api/*`: route handlers.
- `src/proxy.ts`: Next 16 replacement for middleware. It refreshes the Supabase session and redirects signed-out users to /login.
- `src/lib/ai/`: provider-neutral AI layer.
  - `prompts.ts`: prompts plus their zod schemas.
  - `routing.ts`: default task → model routes.
  - `providers.ts`: Anthropic, Gemini and OpenAI over plain HTTP.
  - `execute.ts`: attempts, JSON repair and fallbacks.
  - `run.ts`: server entry point. It reads `model_routes` and logs every attempt to `llm_calls`.
  - `pricing.ts`: USD per 1M tokens.
- `src/lib/learning/`: coverage (text fit; `buildVocab` + SQL `text_fit()` for the library, kept identical by `tests/sql.test.ts`), FSRS (`srs.ts`), answer checking, quotes, grammar map (`RULE_KEYS`).
- `src/lib/import/`: coach book import (`/coach/import`). `sources.ts` fetches Gutenberg, Wikisource (incl. collections), Wikipedia and SNL from an allowlist of hosts and decides `rights` (ok / check / blocked; Norway: author died 70+ years ago); `file.ts` reads .txt/.epub; `analyze.ts` flags old spelling. Saving builds the vocabulary via `src/lib/vocab.ts`.
- `src/lib/learning/wordmap.ts` + `src/lib/wordmap-data.ts`: «Карта слов» (`/map`): the 5000 most frequent forms per language as dictionary words in `word_map` (level from frequency rank, part of speech, theme, translation, «как ещё сказать», root = the basic A1 word a harder word branches from). Her marks are `words` rows with `source = 'map'` (status known/learning); `planMarks()` decides what a mark changes, and a group mark never touches words in review. Lists of her words go through `fetchAll()`: the API returns at most 1000 rows per request.
- `src/lib/video.ts` + `src/components/VideoReader.tsx`: videos are texts of kind `video` whose body is the transcript; `texts.video` holds the player (NDLA's Brightcove player, or an MP4) and each paragraph's [start, end] seconds, so the reader highlights what is being said and jumps the video to a paragraph. Transcripts come from the source's own subtitles (`parseVtt`, `cuesToParagraphs`).
- `src/lib/learning/packs.ts` + `src/lib/packs-data.ts`: «Набор дня» (desk block, `/pack/[id]`, history `/pack`): she picks one of 3 themes (`PACK_THEMES`, matched to `texts.tags` and scenarios) and 15/30/45 min; the pack plans a warm-up review, a video (~93 % known), key words, the theme's conversation (with a «use 3 pack words» goal in `conversations.extra_goals`) and her most frequent mistake's rule. Step progress is derived from her activity (`packState`); words and conversations carry `pack_id` (the basket, «сказано вслух»); `finishPack` stores `results`. Imports tag videos with a theme (`tags`).
- `src/lib/learning/grammar.ts` + `src/lib/learning/sentences.ts`: «Грамматика». Rules (`GRAMMAR`, keys = the tutor's `rule_key`s; adding keys means bumping `tutor_turn`/`talk_feedback`) with formula and typical mistakes; `/grammar/[key]` shows her own mistakes and checked practice (`grammar_drill` AI task; the page checks answers, `grammar.answer` events). Sentence-building notes (`PATTERNS`: one sentence in every variation, parts by role) at `/grammar/build/[key]` with «Собери сама»; «Мои заметки» in `notes`.
- `src/lib/learning/levels.ts`: «на ступень выше» is computed per learner, never stored: a scenario above her speaking level (which then runs at its own level, `talkLevel`), or a video with 85–90 % known words (`group = "stretch"`).
- `src/lib/learning/open-talk.ts` + `src/lib/open-talk-data.ts`: «Собеседник выбирает тему» (`/talk/no-open`, `/talk/en-open`): the AI leads; the theme (`conversations.theme`) is a recently watched video or a key of `OPEN_THEMES`. Prompts `open_talk_start` / `open_talk_turn`.
- `src/lib/text-format.ts`: book body format (blank-line paragraphs, `## ` headings) and `paginate()`.
- `src/lib/speech/`: STT (OpenAI or Gemini) and TTS (Gemini by default; Google Cloud or OpenAI; MP3 cached in the `tts` bucket). The client (`components/audio.ts`) asks for the first sentence and the rest in parallel (`serverChunks`), applies her speed in the player, and falls back to the browser voice (`speech.fallback`).
- `src/lib/session.ts`: `requireSession` for pages (cached per request), `apiSession` and `logEvent` for API routes. `src/components/tracker.tsx` holds the client `track()`.
- `src/lib/log.ts`: `insertLater()` writes `events`, `llm_calls` and `speech_calls` rows in `after()`, so logging never delays a response. Don't `await` log writes in request code.
- `src/app/auth/dev/route.ts`: local sign-in without email (`DEV_LOGIN_EMAIL` in `.env.local`, `next dev` only).
- `supabase/migrations/NNNN_*.sql` hold the schema, and `supabase/seed.sql` holds quotes, scenarios and external books.

## Rules for changes

1. **Log everything.** Each new user action calls `track("area.action", {...})` on the client. Each choice the app makes for her (what to show, what to correct, level changes) calls `logEvent(..., "decision.*", {reason, ...})` on the server. The data is the point of the project.
2. **AI calls go through `runTask(task, prompt, Schema)`**, never through a provider directly. Each new task needs an entry in `types.ts`, a default route in `routing.ts`, and a zod schema in `prompts.ts`.
3. **Prompts are versioned.** Changing wording means bumping `version` in `prompts.ts`. Outcomes are compared by `prompt_id`/`prompt_version` in `llm_calls`.
4. **Schema changes** go in a new numbered migration. Then run `npm run db:types` and use the typed client; jsonb and check-constrained columns are narrowed in `src/lib/db-json.ts`. Put it in a new file (`0009_...sql`); never edit an old one. Each new table gets RLS: learners see their own rows, and coaches see linked learners via `can_read_user()`. After writing and testing a migration, apply it with `npm run db:migrate -- --apply` (it records what ran in `app_private.migrations`); if `SUPABASE_DB_URL` is not set, tell the user to run it in the Supabase SQL Editor. Never pass `--allow-destructive` without the user's explicit go-ahead: the database holds her real progress.
5. **Secrets stay server-side.** Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` may reach the browser. `adminClient()` (service role) is used only in server code that already checked the session.
6. **Original texts only.** Never simplify or generate stories. Copyrighted books are `availability = 'external'` with a link, and companion mode does not store pasted pages.
7. **Pedagogy.** No corrections during a conversation. Afterwards give at most 2 fixes, with a hint (where to look) before the answer. Praise specifically. New phrases go to FSRS review. Reading fit (`fitGroup`): ≥90% known words is «подходит», 85–90% «чуть сложнее» — she reads with word lookup and «Перевод рядом»; 95–98% is the research target for reading without help. Norwegian compounds count as known when all parts are (`wordParts`).
8. **UI text is Russian** (Ukrainian optional through `ui_lang`). Keep the book-like palette in `globals.css` (paper, cloth, brass, oxblood). Design desktop-first, and check at 390 px wide.
9. **Tell her what is new.** Every user-visible change gets a «Что нового» entry (`app_updates`, page `/updates`, badge in the menu, banner on the desk), written in simple Russian for her: post it with `npm run updates:add` once the change is deployed. Import scripts post their own entry when they add texts (`newTexts()` in `scripts/lib.ts`; `--quiet` skips it).
10. **Sign-ups are closed** (migration 0012). A new person needs a row in `signup_allowlist` (SQL Editor) first; the login page only sends links to existing accounts.
11. **Next.js 16**: read `node_modules/next/dist/docs/` before using an unfamiliar API. `PageProps`/`LayoutProps` are generated by `next typegen`. Keep `Date.now()` out of server components (lint `react-hooks/purity`); use `requestClock()` from `src/lib/time.ts`.

## Evaluating models

- Offline: `npm run eval` runs fixed cases per task on every default model that has a key and scores them with a judge model. To choose models: `EVAL_MODELS='[{"provider":"google","model":"gemini-3.8-flash"}]' npm run eval`.
- Live A/B: insert weighted rows into `model_routes` (see README). The coach page and the `v_model_comparison` view compare latency, cost and errors. Learning outcomes come from `feedback_items` (self-fixed rate) and `reviews`.
- Gemini 3.x: thinking uses `thinkingConfig.thinkingLevel`, not `thinkingBudget`. See `geminiThinking()` in `providers.ts`.

## Testing locally against Supabase

`.env.local` can point at the production Supabase project, which holds real learner data, so be careful with writes. A safer setup is a second free Supabase project for development, with migrations and seed run there. For local Postgres-only checks of SQL and RLS, `initdb` into `/var/tmp` and apply the migrations with a stub `auth` schema.
