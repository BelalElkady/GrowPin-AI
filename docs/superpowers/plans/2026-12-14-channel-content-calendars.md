# Channel Content Calendars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A content calendar is made for one chosen channel (Instagram, Facebook, LinkedIn, TikTok, Snapchat, X, YouTube or a blog), with posts shaped for that channel's audience, and its posts download from the report page once the run ends.

**Architecture:** A channel guide per channel lives in code (`src/lib/reports/channels.ts`): audience and tone text for the agents, formats, the parts a post has, and machine-checked limits. A single resolver, `calendarSpec()`, turns a run's stored answers (new or legacy) into everything the worker needs: dates, channel, fields, writer agent and batches. Posts are stored as generic language-suffixed parts (`caption_ar`, `script_en`, ...) with a `channel_key` on each entry. The view, the spreadsheet, the deck and the new Word document all read parts through the guide.

**Tech Stack:** Next.js (read `node_modules/next/dist/docs/` before touching routes), next-intl, Supabase (Postgres + pgTAP), zod, vitest, Playwright, exceljs, pptxgenjs, `docx` (new dependency).

**Spec:** `docs/superpowers/specs/2026-12-14-channel-content-calendars-design.md`

## Global Constraints

- Channels, in this order: `instagram`, `facebook`, `linkedin`, `tiktok`, `snapchat`, `x`, `youtube`, `blog`. One per calendar.
- Social calendars: posts a week 2, 3 or 4. Blogs: articles a week 1 or 2. Lengths `2w` (2 weeks), `1m` (4 weeks), `3m` (12 weeks).
- Article length: `short` = 800 words, `long` = 1,500 words. The body must land within ±20% of the target.
- Audience note: optional, at most 500 characters.
- Blogs have no designer notes. `image_prompts` means a featured-image prompt for a blog, and a cover or thumbnail prompt for TikTok, Snapchat and YouTube.
- Blog with language `both` means two articles per date, one per language, written natively.
- Cost ceiling: social calendars stay at 4 USD. Blogs get `greatest(4, 0.30 × articles × languages)` USD (largest blog = 48 articles = 14.40 USD).
- Old calendars (`platforms` answers, `caption_social_*` and `caption_linkedin_*` fields) keep opening, showing and downloading as today. New runs accept only the new answers.
- Prompt changes are appended as new prompt versions with a marker, never overwriting admin edits (pattern: `supabase/migrations/20261207000300_calendar_writer.sql`).
- Every UI string goes in both `messages/en.json` and `messages/ar.json`.
- Every download goes through `authorize_report_download` (README rule 25).
- Tests run against the **local** Supabase stack only. Run `npx supabase db reset` first. Never start the app by hand: `.env.local` points at the hosted project, so let Playwright build the e2e server, with port 3000 free.
- Before each commit: `npx supabase test db`, `npm run test`, `npm run e2e` (at least the touched specs while iterating, all of it before the final commit), and `npm run check`.

## Review Focus

1. **A run in flight at deploy time with the old answers.** The worker must finish it the old way: legacy fields, legacy channel name. Pinned in Task 5 ("finishes a run started with the old answers").
2. **Changing the channel on the start form after answering.** Answers that don't apply must clear: blog → Instagram clears `article_length` and keeps `per_week` only if it is 2. Instagram → blog clears `designer_notes` and a `per_week` of 3 or 4. Otherwise the form submits an invalid mix that the server refuses with a vague error. Pinned in Task 6.
3. **Blog in both languages.** The English and Arabic articles for one date must both reach the report (merged by `ref`), and the Word file must group them by language. Pinned in Tasks 3 and 8.
4. **Arabic text in the new parts.** Arabic script, title, meta description and body must be checked as right to left, and shown and exported right to left. `slug_ar` is exempt: slugs are Latin. Pinned in Tasks 3 and 8.
5. **An X thread where one post is over 280 characters.** The check must look at each post of the thread, not the whole text, both when writing and in the report's limit mark. Pinned in Tasks 1 and 7.

---

## File map

| File | Responsibility |
|---|---|
| `src/lib/reports/channels.ts` (new) | Channel guides, the parts model, limit checks, which filled parts an entry shows |
| `src/lib/reports/calendar-options.ts` | New answers schema, legacy schema, counts and dates, `calendarSpec()` |
| `src/lib/ai/schemas.ts` | Post parts in the writer's answer and the saved entry (`channel_key`, new parts) |
| `src/lib/ai/contract.ts` | The writer's contract built from fields plus the channel guide |
| `src/lib/ai/transport.ts` | E2e fake writer answers shaped by channel |
| `src/lib/reports/calendar.ts` | Batch checks per channel, merge of several answers per `ref`, `hasPosts` |
| `src/worker/core/calendar-plan.ts`, `src/worker/core/run.ts` | Planner task, writer batches, guide sections in planner, writer and QA messages |
| `supabase/migrations/20261214000100_channel_calendars.sql` (new) | Options validation, cost ceiling, `article_writer`, prompt versions, `docx` format |
| `src/components/runs/calendar-questions.tsx`, `src/lib/runs/validate.ts` | The start form |
| `src/components/reports/calendar-posts.tsx`, `src/lib/pptx/deck.ts` | Showing posts and articles |
| `src/lib/xlsx/calendar-workbook.ts`, `src/lib/docx/blog-document.ts` (new), `src/lib/reports/download-actions.ts`, `src/components/share/download-panel.tsx`, `src/components/reports/report-view.tsx` | Downloads |

---

### Task 1: Channel guides and limit checks

**Files:**
- Create: `src/lib/reports/channels.ts`
- Test: `tests/unit/channels.test.ts`

**Interfaces:**
- Produces:
  - `CHANNELS` (readonly tuple, order above) and `type Channel`
  - `type Part = "on_screen" | "caption" | "hashtags" | "script" | "title" | "meta_description" | "slug" | "focus_keyword" | "body" | "pinned_comment"` (language-bound, stored as `<part>_ar` / `<part>_en`)
  - `type NeutralPart = "category" | "pillar" | "format" | "cta" | "sound" | "visual_direction" | "aspect_ratio" | "image_prompt"`
  - `type ChannelGuide = { key: Channel; name: string; kind: "social" | "blog"; audience: string; tone: string; formats: string[]; parts: Part[]; neutral: NeutralPart[]; pinned: boolean; rules: string[] }`. `name` is the English display name ("X", "YouTube", "Blog"). `audience` and `tone` are English prose for the agents. `rules` holds English writer instructions, one line each, including every limit in words.
  - `channelGuide(c: Channel): ChannelGuide`
  - `type LimitIssue = { field: string; got: number; max: number; min?: number; unit: "chars" | "words" | "tags" }`
  - `limitIssues(channel: Channel, entry: Record<string, unknown>): LimitIssue[]`: the hard limits only, on whatever parts are filled. Used at write time and view time.
  - `articleIssues(entry: Record<string, unknown>, language: "ar" | "en", words: number): string[]`: blog write-time checks, as messages the writer can act on.
  - `entryParts(entry: CalendarEntry): { field: string; part: Part | NeutralPart | LegacyPart; language: "ar" | "en" | null }[]`: the filled parts in display order for the entry's `channel_key`. An entry without `channel_key` uses the legacy order: `on_screen`, `caption_social`, `caption_linkedin`, `hashtags`, `pinned_comment`, `cta`, `visual_direction`, `image_prompt`, `aspect_ratio`. `type LegacyPart = "caption_social" | "caption_linkedin"`.

Guide contents. Copy the spec table.

| Channel | `parts` | `neutral` (always) | `pinned` | Hard limits (`limitIssues`) |
|---|---|---|---|---|
| instagram | on_screen, caption, hashtags, pinned_comment | category, pillar, format, cta | yes | caption ≤ 2200 chars; hashtags 3–5 tags; on_screen ≤ 12 words |
| facebook | on_screen, caption, hashtags, pinned_comment | same | yes | hashtags 0–3; on_screen ≤ 12 words |
| linkedin | on_screen, caption, hashtags, pinned_comment | same | yes | caption ≤ 3000 chars; hashtags 3–5 |
| tiktok | on_screen (labelled Hook), script, caption, hashtags, pinned_comment | + sound | yes | caption ≤ 2200; hashtags 3–5; on_screen ≤ 12 words |
| snapchat | on_screen (one line per snap), script, caption | same as instagram | no | each non-empty line of on_screen ≤ 12 words |
| x | caption (post or thread), hashtags, pinned_comment (first reply) | same | yes | each blank-line-separated paragraph of caption ≤ 280 chars; hashtags 0–2 |
| youtube | title, caption (labelled Description), hashtags (labelled Tags), script, pinned_comment | same | yes | title ≤ 100 chars; caption ≤ 5000; tags 3–8 |
| blog | title, meta_description, slug, focus_keyword, body | category, pillar, format | no | meta_description ≤ 160 chars |

Tag counting: `#`-prefixed tokens, except YouTube, where tags are comma-separated. The `designer_notes` extra adds `visual_direction` and `aspect_ratio` (social only). `image_prompts` adds `image_prompt`.

`articleIssues` checks: `body_<l>` word count within ±20% of `words`; at least 3 lines starting `## `; `focus_keyword_<l>` (case-insensitive) appears in `title_<l>` and in the body's first paragraph.

- [ ] **Step 1: Write the failing tests** in `tests/unit/channels.test.ts`:
  - `it("gives every channel a guide with audience, tone, formats and parts")`: for each of `CHANNELS`, `audience`, `tone`, `formats.length`, `parts.length` and `rules.length` are all truthy.
  - `it("leaves designer notes and comments out of a blog")`: `channelGuide("blog")`: `kind === "blog"`, `pinned === false`, `parts` has `body` and not `hashtags`.
  - `it("checks each post of an X thread, not the whole thread")`: `limitIssues("x", { caption_en: "a".repeat(200) + "\n\n" + "b".repeat(281) })` equals `[{ field: "caption_en", got: 281, max: 280, unit: "chars" }]`. With two 200-char posts it gives `[]`.
  - `it("caps Instagram at five hashtags")`: 6 tags gives `{ field: "hashtags_en", got: 6, min: 3, max: 5, unit: "tags" }`.
  - `it("counts YouTube tags by commas")`: `"a, b, c"` gives `[]`, and `"a, b"` gives an issue with `got: 2, min: 3`.
  - `it("checks every snap's text")`: Snapchat `on_screen_ar` with a 13-word second line gives one issue with `got: 13`.
  - `it("checks an article's length, headings and keyword")`: a 500-word English body with target 800 gives a message containing `"500"` and `"800"`. A body with 2 `## ` lines gives a heading message. A keyword missing from the title gives a keyword message. A valid article gives `[]`.
  - `it("shows an old entry's parts in the old order")`: `entryParts({ date, channel, format, topic, caption_social_en: "x", caption_linkedin_ar: "y" })` gives fields `["caption_social_en", "caption_linkedin_ar"]`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/channels.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `src/lib/reports/channels.ts`.** Write the `audience`, `tone` and `formats` text from the spec table in a few sentences each. Arabic market note for the agents: "Gulf audiences use Snapchat heavily" goes in Snapchat's audience text.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: channel guides for content calendars`.

---

### Task 2: Answers, schedule and the calendar spec

**Files:**
- Modify: `src/lib/reports/calendar-options.ts`
- Test: `tests/unit/calendar-options.test.ts` (rewrite the cases for the new shape, keep the legacy ones under `describe("old answers")`)

**Interfaces:**
- Consumes: `Channel`, `channelGuide`, `Part`, `NeutralPart` (Task 1).
- Produces:
  - `calendarOptions` (zod, strict): `{ channel: z.enum(CHANNELS), audience: z.string().max(500), length: z.enum(LENGTHS), per_week: 1|2|3|4, article_length: z.enum(["short","long"]).nullable(), language: z.enum(POST_LANGUAGES), designer_notes, image_prompts, summary, review: boolean }`, refined so that:
    - social: `per_week` is 2–4, `article_length` is null.
    - blog: `per_week` is 1–2, `article_length` is not null, `designer_notes` is false.
  - `type CalendarOptions`. The old schema is kept as `legacyCalendarOptions` / `type LegacyCalendarOptions`, unchanged.
  - `ARTICLE_WORDS = { short: 800, long: 1500 }`
  - `postCount(o)`: unchanged meaning (weeks × per_week). Weekdays for `per_week` 1: `[2]` (Tuesday).
  - `postFields(o: CalendarOptions, language?: "ar" | "en"): PostField[]`: neutral parts, then the guide's parts for each language (or only `language` when given). `pinned_comment` uses the one language rule from today: Arabic unless the calendar is English-only. Then the extras. For a blog with `language` given, neutral parts are included only for `"ar"`, or for `"en"` when the calendar is English-only.
  - `type PostField = `` `${Part}_${"ar"|"en"}` | NeutralPart | `${LegacyPart}_${"ar"|"en"}` ``. `ALL_FIELDS` lists every member.
  - `type WriterBatch = { refs: number[]; fields: PostField[]; language: "ar" | "en" | null }`
  - `type CalendarSpec = { channel: Channel | null; channelName: string; count: number; dates: string[]; language: "ar"|"en"|"both"; audience: string; words: number | null; writer: "calendar_writer" | "article_writer"; fields: PostField[]; review: boolean; batches: (refs: number[]) => WriterBatch[] }`
  - `calendarSpec(raw: unknown, today: string): CalendarSpec | null`. New answers come first. Legacy answers map to `channel: null`, today's channel name, today's fields, `calendar_writer`, and batches of 4. `null` when neither parses.
    - Social batches: 4 refs, all fields.
    - Blog batches: 1 ref each. With `both`, the `"ar"` batch comes first, then the `"en"` batch for the same ref, each with `postFields(o, l)`.

- [ ] **Step 1: Write the failing tests:**
  - `it("needs a channel, a length, a pace and a language")`
  - `it("refuses a blog with designer notes, three a week or no article length")`
  - `it("refuses a social calendar with one a week or an article length")`
  - `it("refuses an audience note over 500 characters")`
  - `it("dates one article a week on Tuesdays")`: `scheduleDates({ length: "2w", per_week: 1 }, "2026-12-14")` equals `["2026-12-15", "2026-12-22"]`.
  - `it("asks a TikTok calendar for script and sound, and an X calendar for neither")`
  - `it("writes a blog in both languages as one article per language per date")`: `calendarSpec({...blog, length: "2w", per_week: 1, language: "both"}, today).batches([1, 2])` gives 4 batches, languages `["ar", "en", "ar", "en"]`. Only the `ar` ones hold `category`. Writer is `article_writer`, words 800 or 1500.
  - `it("resolves old answers the old way")`: legacy `{platforms: ["instagram_facebook","linkedin"], ...}` gives `channel: null`, channelName `"Instagram & Facebook + LinkedIn"`, and fields include `caption_linkedin_en`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/calendar-options.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in `calendar-options.ts`. Update the header comment ("Keep in step with private.valid_calendar_options").
- [ ] **Step 4: Run** the tests. Expected: PASS. `npm run check` may now fail in callers. Fix only type errors caused by the rename: keep `parseCalendarOptions` exported, returning the new options or null (Task 5 replaces its worker use).
- [ ] **Step 5: Commit** `feat: content calendar answers name one channel`.

---

### Task 3: Post parts, the writer's contract and batch checks

**Files:**
- Modify: `src/lib/ai/schemas.ts`, `src/lib/ai/contract.ts`, `src/lib/reports/calendar.ts`, `src/worker/core/step.ts`, `src/worker/core/types.ts`
- Test: `tests/unit/ai-contract.test.ts`, `tests/unit/calendar.test.ts`

**Interfaces:**
- Consumes: Task 1 and Task 2 types.
- Produces:
  - `postContent` in `schemas.ts` gains every `` `${Part}_${l}` `` not already there, plus `sound`. Each is `written` (min 1) except `pinned_comment_*` (may be empty).
  - `calendarEntry` gains `channel_key: z.enum(CHANNELS).optional()`.
  - `calendarOutputFor(fields)` is unchanged in shape: it picks from the bigger `fullPost`.
  - `buildSystemPrompt({ body, kind, language, calendarFields, channel?: Channel })`: when `channel` is given, the calendar contract lists the guide's `rules` in place of today's fixed "On-screen text is 5 to 10 words" and "5 to 8 hashtags" lines.
  - `CALENDAR_LANGUAGE_RULE`: "sound" and "slug_*" are added to the parts written in English whatever the report language.
  - `calendarGaps(slots, posts, fields, rules?: { channel: Channel; words: number | null; language: "ar" | "en" | null })`:
    - Today's checks, generalised: every language-bound field except `slug_*` and `hashtags_*` is checked for direction by its suffix.
    - Plus `limitIssues` turned into sentences, e.g. `post 3: caption_en post 2 is 291 characters, keep each post to 280`.
    - Plus `articleIssues` for blogs.
    - The lead-generation pinned comment rule applies only when a `pinned_comment_*` field is asked for.
  - `mergePosts(slots, posts, channel: Channel | null)`: merges every answer with the same `ref` (later answers fill parts the earlier lacked) and sets `channel_key` when `channel` is not null.
  - `hasPosts(items)`: also true when any entry has `caption_ar`, `caption_en`, `body_ar` or `body_en`.

- [ ] **Step 1: Write the failing tests.**
  - `calendar.test.ts`:
    - `it("sends back an X thread post over 280 characters")`
    - `it("sends back an Arabic script written in English")`
    - `it("does not check a slug's direction")`
    - `it("asks no pinned comment of a Snapchat lead post")`
    - `it("merges the Arabic and English article of one date")`: two posts with `ref: 1`, one with `title_ar`/`body_ar`/`category`, one with `title_en`/`body_en`. `mergePosts(..., "blog")[0]` has all five and `channel_key: "blog"`.
    - `it("counts article bodies and generic captions as written posts")`
  - `ai-contract.test.ts`: `it("gives the writer the channel's rules in place of the fixed ones")`. For `channel: "x"` the prompt contains `"280"` and not `"5 to 8 hashtags"`. Without `channel` it still contains `"5 to 8 hashtags"` (legacy).
- [ ] **Step 2: Run** `npx vitest run tests/unit/calendar.test.ts tests/unit/ai-contract.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three files. In `step.ts`, pass `spec.channel` through to `buildSystemPrompt` and `calendarGaps`. Add `channel?: Channel | null`, `words?: number | null` and `postLanguage?: "ar" | "en" | null` to `StepSpec` in `src/worker/core/types.ts`.
- [ ] **Step 4: Run** the tests, then `npm run test`. Expected: PASS (existing worker tests still pass: legacy behaviour unchanged).
- [ ] **Step 5: Commit** `feat: calendar posts have channel-shaped parts and checks`.

---

### Task 4: Database: answers, cost, article writer, prompts, Word downloads

**Files:**
- Create: `supabase/migrations/20261214000100_channel_calendars.sql`
- Create: `supabase/tests/260-channel-calendars.test.sql`

**Interfaces:**
- Produces:
  - `create or replace function private.valid_calendar_options(_o jsonb)`: exactly the keys `article_length, audience, channel, designer_notes, image_prompts, language, length, per_week, review, summary`, with the same rules as Task 2's refinements. `audience` is a string of at most 500 characters; `article_length` is null or `short`/`long`. The old shape is now refused, which `start_run` already relies on.
  - `private.run_cost_ceiling_usd(_type text, _options jsonb)`: for a blog, `greatest(4, 0.30 × weeks × per_week × (2 if both else 1))`; otherwise as today. Replace the trigger function `private.runs_type_ceiling()` to call it with `new.options`. Drop the one-argument version.
  - Agent `article_writer`, kind `calendar`, English and Arabic names "Article Writer" / "كاتب المقالات", on `content_social`'s model, `max_tokens` 8000, temperature 0.6. Its prompt version 1 covers: search-friendly title, meta description, slug, focus keyword, structure with H2/H3, writing natively in the client market's language, ending with a call to action, no invented facts, and following the CHANNEL GUIDE and ARTICLE section of the input.
  - Appended prompt versions, marker `--- CHANNEL v1 ---`, skipped if the marker is present:
    - `calendar_writer`: "When a CHANNEL GUIDE is given, it decides the audience, tone, formats and parts of each post; where it differs from the craft above, follow the guide."
    - `content_social`: "When a CHANNEL GUIDE is given, choose formats only from its list and write each topic for its audience."
    - `qa_reviewer`: "When a CHANNEL GUIDE is given, judge each post against its audience, tone, parts and limits."
  - `authorize_report_download` accepts `'docx'` (replace the `_format not in (...)` line; signature unchanged).

- [ ] **Step 1: Write the failing pgTAP test** `260-channel-calendars.test.sql`, following `250-calendar-options.test.sql`:
  - valid Instagram and blog answers pass `private.valid_calendar_options`
  - refused: blog with `designer_notes`, blog with `per_week` 3, Instagram with `per_week` 1, unknown channel, a 501-character audience, the old `platforms` shape
  - `start_run` with blog `3m`/2/`both` gives `cost_ceiling_usd = 14.40`; blog `2w`/1/`en` gives 4; Instagram gives 4
  - `article_writer` exists, is active with kind `calendar`, and has an active prompt
  - `calendar_writer`, `content_social` and `qa_reviewer` active prompts contain `--- CHANNEL v1 ---`
  - `authorize_report_download(..., 'docx', ...)` succeeds on a passed run, and `'zip'` raises `GP:invalid_input`
- [ ] **Step 2: Run** `npx supabase db reset` then `npx supabase test db`. Expected: 260 fails.
- [ ] **Step 3: Write the migration.** Regenerate types if any signature the app calls changed (`npx supabase gen types typescript --local > src/lib/supabase/database.types.ts`). Only `run_cost_ceiling_usd` changed, and the app doesn't call it.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: all pass, including 240 and 250. Update 250's cases that start runs with the old shape to the new shape, and add one asserting the old shape is now refused.
- [ ] **Step 5: Commit** `feat(db): channel calendar answers, blog cost ceiling, article writer, Word downloads`.

---

### Task 5: The worker plans and writes per channel

**Files:**
- Modify: `src/worker/core/calendar-plan.ts`, `src/worker/core/run.ts`, `src/lib/ai/transport.ts`, `src/lib/ai/schemas.ts` (`cannedOutput("calendar")` gains a sample for every new part)
- Test: `tests/unit/worker-calendar.test.ts`, `tests/unit/worker-fake-store.ts` (fixtures)

**Interfaces:**
- Consumes: `calendarSpec`, `CalendarSpec`, `WriterBatch` (Task 2); `channelGuide` (Task 1); `calendarGaps` and `mergePosts` (Task 3); `StepSpec.channel` / `words` / `postLanguage` (Task 3).
- Produces:
  - `calendarPlan(spec: CalendarSpec, requested: string[], active: string[]): CalendarRunPlan | null`. The task text takes its count, channel name and dates from `spec`. With a channel, it lists the guide's formats ("choose each format from: ...") and, for a blog, asks for a working title and focus keyword in each topic.
  - `channelBlock(spec: CalendarSpec): string` in `run.ts`: `""` for legacy. Otherwise a `section("CHANNEL GUIDE", ...)` with name, audience, tone, formats and parts, plus `section("AUDIENCE NOTE FROM THE AGENCY", spec.audience)` when it isn't empty, plus for a blog `section("ARTICLE", "About N words, in <language>.")`.
  - `channelBlock` is added to the content specialist's message, every writer message, and the QA message.
  - Writer steps: `spec.batches(slots.map(s => s.ref))` in groups of `CALENDAR_PARALLEL`. Each gets `stepKey` `cal:N` (numbering unchanged, so `flow.ts`, `live.ts` and `actions.ts` keep working), `agentKey: spec.writer`, `calendarFields: batch.fields`, `channel`, `words`, `postLanguage: batch.language`.
  - The final merge is `mergePosts(slots, posts, spec.channel)`.
  - Fake transport: reads `CHANNEL GUIDE\n<name>` from the messages. The canned sample keeps each part within its channel's limits (X caption under 280 characters). A blog body has 3 `## ` headings and, with the `ARTICLE` section's word count, repeats a sentence to that length. `ref` and `category` come from POSTS TO WRITE as today.

- [ ] **Step 1: Write the failing tests** in `worker-calendar.test.ts`:
  - `it("gives the planner, the writer and the check the channel guide and the audience note")`
  - `it("asks a TikTok writer for scripts and an X writer for no on-screen text")`: the inspected `calendarFields` of `cal:1`.
  - `it("writes a blog one article per step with the article writer")`: blog `2w`/1/`both` gives steps `cal:1` to `cal:4` with agent `article_writer`, and the report's 2 entries each have `title_ar`, `title_en` and `channel_key: "blog"`.
  - `it("finishes a run started with the old answers")`: old `platforms` options give fields including `caption_social_en`, and no `channel_key` in the report.
- [ ] **Step 2: Run** `npx vitest run tests/unit/worker-calendar.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `run.ts`, replace `parseCalendarOptions` / `plannedSlots(options, ...)` / `postFields` with `calendarSpec(run.options, today)`. `plannedSlots` now takes `(spec: Pick<CalendarSpec, "dates" | "channelName">, outputs)`.
- [ ] **Step 4: Run** `npm run test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): content calendars are planned and written for their channel`.

---

### Task 6: The start form

**Files:**
- Modify: `src/components/runs/calendar-questions.tsx`, `src/lib/runs/validate.ts` (uses the new `calendarOptions`; no logic change), `messages/en.json`, `messages/ar.json` (`runs.calendar.*`)
- Test: `tests/unit/calendar-start.test.ts`, `tests/unit/calendar-questions.test.ts` (new, pure functions only)

**Interfaces:**
- Consumes: `calendarOptions`, `CHANNELS`, `channelGuide`, `postCount` (Tasks 1–2).
- Produces:
  - `type CalendarDraft`: every required answer nullable, `audience: ""`.
  - `EMPTY_CALENDAR`.
  - `withChannel(draft: CalendarDraft, channel: Channel): CalendarDraft`: clears answers that don't apply (Review Focus 2).
  - `completeCalendar(draft)`: unchanged meaning.

Form order and test ids:
1. Channel radio chips `cal-channel-<key>`.
2. Audience textarea `cal-audience` (`maxLength` 500). Its placeholder is the channel's typical audience from `runs.calendar.audienceHint.<channel>`.
3. Length `cal-length-*`.
4. `cal-perweek-*`. Values 2–4 for social, 1–2 for blog. The legend reads "Articles a week" for a blog.
5. For a blog, `cal-articlelength-short|long`.
6. `cal-language-*`. For a blog with `both`, a note `cal-both-cost` says it writes two articles per date and costs about twice as much.
7. Extras: `cal-designer_notes` hidden for a blog. `cal-image_prompts` titled "Featured-image prompt" for a blog and "Cover prompt" for the video channels.

The count line reads `willWrite` or `willWriteArticles` (`cal-count`). Labels for every channel go in `runs.calendar.channel.<key>`, in both languages.

- [ ] **Step 1: Write the failing tests.**
  - `calendar-questions.test.ts`: `it("clears answers that do not fit a new channel")` for both directions in Review Focus 2.
  - `calendar-start.test.ts`: update `answers` to the new shape. Add `it("refuses the old answers")` (`platforms` gives `invalid_input`).
- [ ] **Step 2: Run** `npx vitest run tests/unit/calendar-questions.test.ts tests/unit/calendar-start.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the form and messages. The Arabic copy is written natively, not translated word for word.
- [ ] **Step 4: Run** the tests and `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the content calendar starts with one channel`.

---

### Task 7: Showing posts and articles

**Files:**
- Modify: `src/components/reports/calendar-posts.tsx`, `src/lib/pptx/deck.ts`, `src/lib/pptx/labels.ts`, `messages/*.json` (`reports.posts.part.*`, `reports.posts.channelPart.<channel>.<part>` overrides: TikTok `on_screen` = Hook, YouTube `caption` = Description and `hashtags` = Tags, X `caption` = Post or thread and `pinned_comment` = First reply, Snapchat `on_screen` = Snap text)
- Test: `tests/unit/pptx-deck.test.ts`; component behaviour is covered by e2e (Task 9)

**Interfaces:**
- Consumes: `entryParts`, `limitIssues`, `channelGuide` (Task 1); `hasPosts` (Task 3).
- Produces:
  - A `Post` that renders `entryParts(item)` with the part label (channel override first) and the language tag. `Copy` is used for language-bound parts, `Note` for neutral ones.
  - Thread and script parts render one numbered line per paragraph or line.
  - A part with a `limitIssues` entry shows `data-testid="post-limit"` with `got / max` and the unit.
  - Entries with `channel_key === "blog"` render as an `Article` card: title, focus keyword and meta description in the summary. Opened, it shows the body through the existing Markdown renderer used for narratives. With both languages, it shows each article in its own direction.
  - Deck: post slides use `entryParts` minus `body_*`. A blog shows title, meta description and keyword per article. The deck test asserts a blog entry's slide holds the title and not the body.

- [ ] **Step 1: Write the failing test** in `pptx-deck.test.ts`: `it("shows a blog article's title and description, not its body")`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/pptx-deck.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the view, the deck and the messages. Remove the `downloadHref` link from `CalendarPosts`: Task 8 places the download panel on the report itself.
- [ ] **Step 4: Run** `npm run test && npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: posts and articles show the parts of their channel`.

---

### Task 8: Downloads: per-channel sheet, Word articles, download on the report

**Files:**
- Modify: `src/lib/xlsx/calendar-workbook.ts`, `src/lib/xlsx/labels.ts`, `src/lib/reports/download-actions.ts`, `src/components/share/download-panel.tsx`, `src/components/reports/report-view.tsx`, `src/components/reports/report-sections.tsx`, `src/app/[locale]/app/[agencyId]/runs/[runId]/report/share/page.tsx`, `messages/*.json` (`share.download.docx`, workbook column labels for the new parts)
- Create: `src/lib/docx/blog-document.ts`, `src/lib/docx/labels.ts`
- Test: `tests/unit/calendar-workbook.test.ts`, `tests/unit/blog-document.test.ts` (new), `tests/unit/report-download-action.test.ts`
- Dependency: `npm install docx`

**Interfaces:**
- Consumes: `entryParts`, `channelGuide` (Task 1); `hasPosts` (Task 3); `parseMarkdown` (`src/lib/reports/markdown.ts`).
- Produces:
  - Workbook: for entries with `channel_key`, the post columns are `entryParts` fields (minus `body_*`) labelled per channel. For a blog, the columns are date, title, focus keyword, meta description, slug and category, with no body. Legacy entries use today's columns.
  - `buildBlogDocument(input: { language: "ar" | "en"; title: string; narrative: string; items: CalendarEntry[]; labels: BlogDocumentLabels }): Promise<Uint8Array>`
    - Cover: title and period.
    - Overview: the narrative.
    - Schedule table: date, title, focus keyword, category.
    - Then one article per page (page break before each): title as Heading 1, then a small block with meta description, slug and keyword, then the body (`##` becomes Heading 2, `###` Heading 3, lists, bold).
    - Articles are grouped by language, Arabic first when the report is Arabic, otherwise English first. Arabic paragraphs are `bidirectional: true` and right-aligned.
  - `downloadReportAction` format `"pptx" | "xlsx" | "docx"`. `docx` requires `hasPosts` and at least one entry with `channel_key === "blog"`, otherwise `invalid_input`. File name `...-v<N>.docx`.
  - `DownloadPanel` gains `articleVersions: number[]` and a `download-docx` button.
  - `ReportView`: when `canEdit` and the shown version `hasPosts`, renders `<DownloadPanel deck={false} ...>` at the top of the calendar section (`data-testid="report-download"`), with `calendarVersions` and `articleVersions` worked out as on the share page. The share page passes `articleVersions` too.

- [ ] **Step 1: Write the failing tests.**
  - `calendar-workbook.test.ts`:
    - `it("shows only a TikTok calendar's columns")`: the header row has Hook and Script and no LinkedIn column.
    - `it("lists a blog's articles without their bodies")`
  - `blog-document.test.ts`, unzipping with jszip as the workbook test does:
    - `it("puts one article on each page with real headings")`: `word/document.xml` contains `w:pStyle w:val="Heading2"` and one page break per article after the first.
    - `it("groups both languages and lays Arabic out right to left")`: the Arabic article's paragraphs carry `<w:bidi/>`, and all Arabic titles come before the English ones in an Arabic report.
  - `report-download-action.test.ts`:
    - `it("builds a Word file for a blog calendar")`
    - `it("refuses a Word file for a social calendar")`
- [ ] **Step 2: Run** `npx vitest run tests/unit/calendar-workbook.test.ts tests/unit/blog-document.test.ts tests/unit/report-download-action.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Install `docx` and record it in `package.json`.
- [ ] **Step 4: Run** `npm run test && npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: channel calendars download as a sheet or a Word document from the report`.

---

### Task 9: End-to-end, README and release note

**Files:**
- Modify: `e2e/calendar.spec.ts`, `README.md` (rules 25 and 26, deploy note)

- [ ] **Step 1: Update `e2e/calendar.spec.ts`.**
  - The `answer()` helper clicks `cal-channel-<channel>` in place of platforms.
  - Existing tests become an Instagram calendar. The expected count text stays `"4 posts will be written."`.
  - Add `test("a blog calendar writes articles and downloads them as a Word document")`:
    - Start: Blog, `2w`, 1 a week, short, English.
    - `cal-count` reads `"2 articles will be written."`.
    - Wait for completion. The report shows 2 article cards with titles.
    - `report-download` → `download-docx` saves a `.docx` whose `word/document.xml` holds `Heading2`.
  - In the existing Instagram test, download the spreadsheet from the report page: `report-download` is visible there and `download-xlsx` saves a file. Keep the share-page download assertion as it is.
- [ ] **Step 2: Run** `npx supabase db reset`, make sure port 3000 is free, then `npm run e2e -- e2e/calendar.spec.ts e2e/share.spec.ts`. Expected: PASS.
- [ ] **Step 3: Update README.**
  - Rule 26: answers are now channel, audience, length, pace, article length, language and extras. Channel guides live in `src/lib/reports/channels.ts`. Blogs are written by `article_writer` one article per step. Legacy answers are still read for old runs.
  - Rule 25: add the Word document (`src/lib/docx/`).
  - Deploy note: push migration `20261214000100` and redeploy the website and the worker. Choose a strong model for `article_writer` in the admin panel.
- [ ] **Step 4: Run the full gate:** `npx supabase test db && npm run test && npm run e2e && npm run check`. Expected: all pass.
- [ ] **Step 5: Commit** `docs: channel content calendars in the README` (include the e2e changes).
