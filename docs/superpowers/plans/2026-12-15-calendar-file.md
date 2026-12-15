# Calendar File Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A finished content calendar downloads as an `.ics` file that Google Calendar, Outlook and Apple Calendar import, under the same rules as the spreadsheet.

**Architecture:** A pure builder in `src/lib/ics/` turns the report's calendar entries into RFC 5545 text. `downloadReportAction` gains the format `ics`; `authorize_report_download` accepts it, so the sharing rules and the audit apply unchanged. The download panel shows a third calendar button.

**Tech Stack:** Next.js 16, next-intl, Supabase (pgTAP), Zod 4, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-15-account-check-design.md`, section "Part 1: calendar file".

## Global Constraints

- README rules apply; in particular 8 (every string in `messages/en.json` and `messages/ar.json`, identical keys), 10 (`GP:` codes), 25 (files built only after `authorize_report_download`; a file holds what the shared page holds).
- One all-day event per calendar entry on its date: `DTSTART;VALUE=DATE:YYYYMMDD`, `DTEND;VALUE=DATE:` the next day.
- `SUMMARY`: a blog entry's title in the report's language (else its topic); any other entry `<entry.channel>: <entry.topic>`.
- `DESCRIPTION`: `<format> · <category label>`, a blank line, then the main text in the report's language, cut to 1,000 characters (cut on a code point, ending `…`). Main text: the first non-empty field of `caption_`, `caption_social_`, `caption_linkedin_`, `script_`, `meta_description_`, `on_screen_` with the report's language suffix; if none, the same list in the other language; if none, no main text. No link to the report.
- `UID`: `<run id>-<date>-<n>@growpin`, `n` counting entries on that date from 1 in report order.
- Text escaping: `\` → `\\`, `;` → `\;`, `,` → `\,`, new line → `\n`. Lines end `\r\n` and fold at 75 octets of UTF-8 (continuation lines start with one space) without splitting a character.
- Calendar header: `VERSION:2.0`, `PRODID:-//GrowPin//Content Calendar//EN`, `CALSCALE:GREGORIAN`, `METHOD:PUBLISH`, `X-WR-CALNAME:` the title.
- Format key `ics`; file name `<client>-<type>-v<version>.ics` (the existing `safeName` pattern).
- Gate before each commit that touches code: `npx supabase test db`, `npm run check`; from Task 3, `npm run e2e`. The local Supabase is shared with the client-assistant worktree: run `npx supabase db reset` before pgTAP. Never run e2e against a server started by hand.

## Review Focus

- An Arabic caption whose UTF-8 bytes cross the 75-octet fold: no character split, and unfolding gives back the exact text (Task 1 unit).
- A caption with commas, semicolons, a backslash and new lines: escaped so the description reads back unchanged (Task 1 unit).
- Two posts on the same date: two events with different `UID`s (`-1`, `-2`) (Task 1 unit).
- A report that did not pass QA: the file needs the override like the spreadsheet, and the download is audited with `format = 'ics'` (Task 2 pgTAP, Task 3 unit).
- An older report holding only a plan of dates (no written posts): no calendar file button, and the action refuses `ics` with `invalid_input` (Task 3 unit and component condition).

---

### Task 1: The calendar file builder

**Files:**
- Create: `src/lib/ics/calendar-file.ts`
- Test: `tests/unit/ics-calendar-file.test.ts`

**Interfaces:**
- Produces:
  - `escapeText(s: string): string`
  - `foldLine(line: string): string` (returns the folded line joined with `\r\n `, no trailing `\r\n`)
  - `buildCalendarFile(input: { runId: string; language: "ar" | "en"; title: string; items: CalendarEntry[]; categories: Record<string, string>; now: Date }): string`
  - `categories` maps `engagement` and `lead_generation` to labels; an unknown category shows as is.

- [ ] **Step 1: Write the failing tests** in `tests/unit/ics-calendar-file.test.ts`, with a small `unfold(text)` helper (`text.replace(/\r\n /g, "")`) and a `prop(event, name)` helper:
  - `escapeText("a,b;c\\d\ne")` is `"a\\,b\\;c\\\\d\\ne"`.
  - `foldLine` of a 200-character ASCII line: every physical line is ≤ 75 octets and unfolding gives back the input.
  - `foldLine` of `"DESCRIPTION:" + "فيه فرق كبير ".repeat(20)`: every physical line is ≤ 75 octets by `Buffer.byteLength`, no line contains `�` after `Buffer.from(line).toString()`, and unfolding gives back the input.
  - `buildCalendarFile` with two Instagram entries on `2027-01-04` and one on `2027-01-06` (`channel: "Instagram"`, `channel_key: "instagram"`, captions in both languages) and `language: "en"`:
    - starts with `BEGIN:VCALENDAR\r\n`, ends with `END:VCALENDAR\r\n`, every line ends `\r\n`;
    - has 3 `BEGIN:VEVENT`;
    - UIDs are `<runId>-2027-01-04-1@growpin`, `<runId>-2027-01-04-2@growpin`, `<runId>-2027-01-06-1@growpin`;
    - the first event has `DTSTART;VALUE=DATE:20270104` and `DTEND;VALUE=DATE:20270105`; an entry on `2027-12-31` ends `20280101`;
    - `SUMMARY:Instagram: <topic>`; `DESCRIPTION` unescaped starts with `Reel · Engagement` then a blank line, then the English caption;
    - `DTSTAMP` is `now` in `YYYYMMDDTHHMMSSZ`.
  - With `language: "ar"`, the description holds the Arabic caption; an entry with only `caption_en` falls back to it.
  - A blog entry (`channel_key: "blog"`, `title_ar`, `meta_description_ar`) with `language: "ar"`: `SUMMARY` is the Arabic title and the description holds the Arabic meta description.
  - A 3,000-character caption: the unescaped main text is at most 1,001 characters and ends `…`.
  - An entry with no written parts (plan only) still gets an event, with the description `<format> · <category>` only (category missing → just the format).
  - The text contains no `http`.
- [ ] **Step 2: Run** — `npx vitest run tests/unit/ics-calendar-file.test.ts` — expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/lib/ics/calendar-file.ts` per Global Constraints. Fold by walking code points (`for (const ch of line)`) and counting `Buffer.byteLength(ch)`; the first physical line holds 75 octets, each continuation 74 plus its leading space. Sort entries by date with a stable sort before numbering.
- [ ] **Step 4: Run** — same command, then `npm run check` — expected: PASS.
- [ ] **Step 5: Commit** — `git add src/lib/ics tests/unit/ics-calendar-file.test.ts && git commit -m "feat: build a content calendar as a calendar file"`

### Task 2: Allow the `ics` format (database)

**Files:**
- Create: `supabase/migrations/20261215000100_ics_download.sql`
- Test: `supabase/tests/270-ics-download.test.sql`

**Interfaces:**
- Consumes: `public.authorize_report_download` as last defined in `20261214000100_channel_calendars.sql`.
- Produces: the same function, accepting `_format = 'ics'`.

- [ ] **Step 1: Write the failing pgTAP test** `supabase/tests/270-ics-download.test.sql`, fixtures in the style of `260-channel-calendars.test.sql` (a passing calendar run and a `not_checked` one, owner and viewer). Assert:
  - as owner, `authorize_report_download(<pass run>, 1, 'ics', false, false)` lives, and an `audit_log` row `report.downloaded` has `metadata->>'format' = 'ics'`;
  - on the `not_checked` run without override → `GP:share_needs_override`; with override it lives and a `report.qa_override` row is written;
  - as viewer → `GP:not_allowed`;
  - `'zip'` still raises `GP:invalid_input`.
- [ ] **Step 2: Run** — `npx supabase db reset && npx supabase test db` — expected: 270 fails (`ics` is `invalid_input`).
- [ ] **Step 3: Write the migration**: `create or replace function public.authorize_report_download(...)` copying the body from `20261214000100_channel_calendars.sql` with the format list `('pptx', 'xlsx', 'docx', 'ics')`. Keep the existing `revoke`/`grant` lines as that migration has them.
- [ ] **Step 4: Run** — `npx supabase db reset && npx supabase test db && npm run db:types` — expected: all pass; the types file shows no change (same signature).
- [ ] **Step 5: Commit** — `git add supabase && git commit -m "feat(db): calendar file downloads are authorised and audited"`

### Task 3: The download action, the button and the e2e

**Files:**
- Modify: `src/lib/reports/download-actions.ts`, `src/components/share/download-panel.tsx`, `messages/en.json`, `messages/ar.json`, `README.md` (rule 25)
- Test: `tests/unit/report-download-action.test.ts`, `e2e/calendar.spec.ts`

**Interfaces:**
- Consumes: Task 1's `buildCalendarFile`; Task 2's format.
- Produces: `requestSchema.format` includes `"ics"`; test id `download-ics`; messages `share.download.ics` ("Download calendar file" / "تنزيل ملف التقويم") and `share.download.icsNote` ("Opens in Google Calendar, Outlook and Apple Calendar. Importing a newer version into Google Calendar may add the posts again." / "يفتح في تقويم Google وOutlook وتقويم Apple. استيراد نسخة أحدث في تقويم Google قد يضيف المنشورات مرة أخرى.").

- [ ] **Step 1: Write failing tests.**
  - In `report-download-action.test.ts` (mock `@/lib/ics/calendar-file` like the other builders): format `ics` on a report with written posts calls `authorize_report_download` with `_format: "ics"`, then `buildCalendarFile` with the run id, the report's language, the calendar items and category labels from `reports.posts` (`engagement`, `leadGeneration` mapped to `engagement`, `lead_generation`); the file name ends `-v1.ics` and the base64 decodes to the builder's string as UTF-8. On a report without written posts it returns `invalid_input` without calling the RPC. An RPC error `GP:share_needs_override` comes back as that code and nothing is built.
  - In `e2e/calendar.spec.ts`, in the Instagram test after the spreadsheet download from the report: click `download-ics` inside `report-download`, expect the file name `Nile Dental-content_calendar-v1.ics`, read it, and assert it starts `BEGIN:VCALENDAR`, has as many `BEGIN:VEVENT` as the report has `report-post` items, and contains `SUMMARY:Instagram: `. In the blog test, assert `download-ics` is also offered.
- [ ] **Step 2: Run** — `npx vitest run tests/unit/report-download-action.test.ts` — expected: FAIL.
- [ ] **Step 3: Implement.**
  - Action: add `"ics"` to the enum; refuse `ics` when `!hasPosts(calendar)` (as `xlsx`); after the RPC, build with `buildCalendarFile({ runId, language, title: \`${run.clientName} · ${run.typeName[language]}\`, items: data!.calendar, categories, now: new Date() })` and return `Buffer.from(text, "utf8")` through the existing `file()` helper.
  - Panel: `download(format: "pptx" | "xlsx" | "docx" | "ics")`; when `sheet` is true, an outline button `download-ics` after the spreadsheet button, with `t("ics")`, and below the buttons a muted `t("icsNote")` paragraph shown only with it.
  - Messages in both files; README rule 25 lists "the calendar file, `src/lib/ics/`" with the other files.
- [ ] **Step 4: Run the full gate** — `npx supabase db reset && npx supabase test db && npm run check && npm run e2e` — expected: all pass.
- [ ] **Step 5: Commit** — `git add src messages README.md tests e2e && git commit -m "feat: download a content calendar as a calendar file"`
