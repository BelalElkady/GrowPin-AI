# Channel content calendars: design

Date: 2026-12-14. Status: draft for approval.

## Intent

An agency starting a content calendar picks **one channel**: Instagram, Facebook, LinkedIn, TikTok,
Snapchat, X, YouTube or a blog. Everything after that is shaped for that channel and the people who
use it. A TikTok calendar is short video scripts, an X calendar is short posts and threads, a
LinkedIn calendar is professional posts, and a blog calendar is full articles. When the run
finishes, the agency downloads the posts straight from the report.

Why: agencies deliver per-channel content their clients can publish as is. Today every post is
one row with an "Instagram & Facebook" caption and a LinkedIn caption written side by side. That
fits neither channel's audience, and it doesn't cover video-first channels or blogs at all.

## Goals

- One channel per calendar, chosen first on the start form. The rest of the form adapts to it.
- Each channel has a **channel guide** covering its audience, tone, the parts a post has, and its
  limits. The guide drives the plan, the writing, the checks, the report view and the download.
- Optionally, the person can say who follows this client on this channel. That note goes to the
  planner and the writer with the channel's typical audience.
- Blog calendars produce finished articles, written by their own writer, one article per step.
- A finished calendar can be downloaded from the report page. Social channels download as the
  Excel sheet with that channel's columns only. A blog downloads as a Word document.

## Non-goals

- Several channels in one calendar. A second channel is a second run.
- Publishing or scheduling posts on the platforms themselves.
- Generating images or video. Image prompts and scripts stay text.
- Editing channel guides from the admin panel. That is a possible later step (option 3 below).
- Changing any deliverable other than the content calendar.

## Anti-goals (failure even if it works)

- The same text pasted across channels with only the length changed.
- A post that breaks its channel's hard limit (an X post over 280 characters, more than 5 Instagram
  hashtags).
- Invented facts, testimonials, prices or results. The existing rule stays.
- Older calendars ("Instagram & Facebook" + LinkedIn) failing to open or download.

## Approaches considered

1. **Channel guides in code, one social writer, plus an article writer (chosen).** A guide per
   channel lives in code: the audience and tone text that goes to the agents, the parts a post
   has, and the limits the app checks. The existing `calendar_writer` gets the chosen channel's
   guide in its task. Blogs get a separate `article_writer`, because the output is a different
   kind of thing. Adding a channel means adding one guide. Chosen for the least to maintain while
   still giving each channel its own shape.
2. **One writer agent per platform.** Eight admin-tunable prompts. It gives the most control per
   channel, but the checks and download columns would still need per-channel code, so it costs
   more for little gain.
3. **Guides editable from the admin panel.** The tone text lives in the database. It's more
   flexible but needs an admin screen. It can be layered on top of option 1 later.

## The start form

Questions in order. The ones marked *social* or *blog* appear only for that kind of channel.

1. **Channel** (required, choose one): Instagram, Facebook, LinkedIn, TikTok, Snapchat, X,
   YouTube, Blog article.
2. **Who follows this client here?** (optional, up to 500 characters). The hint shows the
   channel's typical audience as a starting point.
3. **Length** (required): 2 weeks, 1 month, 3 months (as today).
4. *social*: **Posts a week** (required): 2, 3, 4 (as today).
   *blog*: **Articles a week** (required): 1 or 2.
5. *blog*: **Article length** (required): short (about 800 words) or long (about 1,500 words).
6. **Language** (required): Arabic, English, both (as today). For a blog, "both" means two
   articles, one per language, written natively rather than translated. The form says this costs
   about twice as much.
7. **Extras** (off by default, except the quality check):
   - *social*: designer notes (visual direction + aspect ratio), image prompts (a cover or
     thumbnail prompt for the video channels), Director's summary, quality check.
   - *blog*: featured-image prompt, Director's summary, quality check. There are no designer
     notes.

The count line reads "N posts will be written" or "N articles will be written".

Changing the channel clears the answers that don't apply to the new channel.

## Channel guides

Every guide holds four things: the **audience and tone** text given to the planner and the writer,
the **formats** the planner may choose from, the **parts** each post has (in each chosen
language where the part is language-bound), and the **checks**. The figures below are the
starting values. The builder may refine the tone wording but not drop a part or a check.

| Channel | Audience and tone (summary) | Formats | Parts of a post | Checks |
|---|---|---|---|---|
| Instagram | Visual browsers, mostly under 35. Hook first, warm, short. | Reel, carousel, single image, story | on-screen hook, caption, hashtags, CTA | caption ≤ 2,200 chars; hook ≤ 12 words; 3–5 hashtags |
| Facebook | Broader and older, community-minded. Story-led, conversational, can link out. | Image post, video, Reel, link post | on-screen hook, caption (longer, may end with a link placeholder), hashtags, CTA | 0–3 hashtags; hook ≤ 12 words |
| LinkedIn | Professionals and decision makers. Opens with an insight, business register, no slang. | Text post, document carousel, image, short video | on-screen hook (carousel cover), caption, hashtags, CTA | caption ≤ 3,000 chars; 3–5 hashtags |
| TikTok | Entertainment-first, young. Native, fast, personality-led. | Short video (15–60 s) | hook (first 2 seconds), script, on-screen text, sound idea, caption, hashtags, CTA | caption ≤ 2,200 chars (aim much shorter); 3–5 hashtags; script has a hook line |
| Snapchat | Young, casual, everyday, Gulf-heavy. Personal and playful. | Story (3–6 snaps), Spotlight video | script (snap by snap), on-screen text, caption, CTA | each snap's text ≤ 12 words; no pinned comment |
| X | News and opinion, quick readers. Sharp, opinionated, conversational. | Single post, thread (3–6 posts) | post text or thread, hashtags, CTA | each post in a thread ≤ 280 chars; 0–2 hashtags |
| YouTube | Searchers who will watch longer. Clear value up front, search-friendly titles. | Short (≤ 60 s), long video | title, description, tags, script (Short) or outline with timestamps (long video), CTA | title ≤ 100 chars; description ≤ 5,000 chars; 3–8 tags |
| Blog | Searchers and readers who want depth. Clear, structured, search-friendly, the brand's voice. | Guide, how-to, list, opinion, case-style (no invented clients) | title, meta description, slug, focus keyword, article body with H2/H3 headings, CTA | meta description ≤ 160 chars; body word count within ±20% of the chosen length; at least 3 H2 headings; focus keyword in title and first paragraph |

These carry over to every social channel as they work today:

- category (60/40 engagement and lead generation)
- pillar
- idea
- the pinned comment on lead-generation posts. It applies wherever a channel has comments; on X
  it is the first reply. Snapchat leads with its CTA instead.
- the Arabic and English rules: native dialect, the Arabic text checked as right to left, the
  English text checked as not.

Articles keep the category and pillar. They have no pinned comment, and they end with a CTA.

Instagram's hashtag cap is uncertain: most 2026 coverage reports a cut to 5, while Instagram's own
help pages may still say 30. The guide uses 3–5, which is safe either way.

## The workflow, per channel

- **Plan.** The content specialist step stays as it is (`calendarPlan`), with three changes. Its
  task names the channel, includes the guide's audience and tone text and the person's audience
  note, and limits formats to the guide's list. It also gets the dates for the chosen cadence. For
  a blog the dates come from articles a week. For a blog the planner also gives each article a
  working title and a focus keyword in the topic.
- **Write, social.** The `calendar_writer` writes posts a few per step, as today (`cal:1`,
  `cal:2`, ...). Its task carries the channel guide (audience, tone, parts, limits) and the
  audience note. Its answer schema asks only for the channel's parts in the chosen languages. A
  new prompt version is appended to its active prompt, so admin edits are kept: the channel guide
  in the task now decides the shape. This replaces the old Instagram/Facebook + LinkedIn wording.
- **Write, blog.** A new `article_writer` agent writes one article per step (`art:1`, `art:2`,
  ...), and one per language when the language is "both". It starts on the content specialist's
  model, like the calendar writer did. It gets the whole plan so articles don't overlap.
- **Check.** Each batch is checked against the guide's parts and limits, in words the writer can
  act on (`calendarGaps` grows per-channel rules). As today, a failing batch is retried with that
  feedback, up to the step's three attempts, and the last attempt keeps what was written. The
  report view runs the same limit checks when it shows a post and marks any part over its limit
  (for example "283 / 280 characters"), so the agency sees it before publishing.
- **Cost.** Social calendars keep the 4 USD ceiling. Blog calendars get their own ceiling, set so
  the largest one fits: 3 months, 2 a week, long, both languages, which is 48 articles. The
  builder measures one long article's cost and sets the ceiling from that, with headroom. If that
  ceiling is unreasonable, the builder caps the blog form instead (for example, no "both" with
  "long" over 1 month) and says so.
- **Consolidation, summary and quality check** run as today. The quality reviewer also gets the
  channel guide, so it judges posts against their channel.

## The report

- Posts show the parts of their channel, with the channel's own labels (Hook, Script, Thread,
  Title, Meta description, and so on). Each part appears in the language it is written in, as
  today. A thread or a script shows as numbered posts or snaps.
- A blog article shows as a card with its title, focus keyword and meta description. It opens to
  show the article with its headings.
- When the run has finished and the report has written posts, a **Download** section sits at the
  top of the calendar on the report page. It uses the same rules as today: nothing for a blocked
  report, and the audited "I understand" confirm box when the quality check didn't pass or was
  switched off. The panel on the Share page stays as it is.

## Downloads

- **Social:** the existing Excel workbook (overview, posts, monthly mix). The posts tab shows the
  columns for this channel's parts only, labelled for the channel. A thread or script goes in one
  cell, numbered, one post or snap per line.
- **Blog:** a Word document. A cover page shows the client, the period and an overview. A schedule
  table follows (date, title, focus keyword, category). Then comes one article per page: title,
  meta description, slug and keyword as a small header block, then the body with real Word
  headings. Arabic articles run right to left. With "both", each language's articles are grouped
  together. The Excel schedule is also offered for a blog, with no body column.
- **PowerPoint** keeps showing the calendar as a table of dates and topics, as today.
- Every download goes through `authorize_report_download`, which gets a new `docx` format, and is
  audited (README rule 25).

## Older calendars

- Runs started with the old answers (`platforms: ["instagram_facebook", "linkedin"]`) still open,
  show and download exactly as today. The parser reads both shapes, and old post fields
  (`caption_social_*`, `caption_linkedin_*`) still render.
- New runs must use the new answers. `start_run` (via `private.valid_calendar_options`) accepts
  only the new shape.

## Constraints

- README architecture rules apply. In particular, rule 26 (answers validated in
  `calendar-options.ts` and again in the database, kept in step) must be updated for the new
  shape, and rule 25 for the Word download.
- The saved report must say which channel its posts are for (for example a channel key on each
  entry). The client's shared page and the downloads read only the report version, not the run's
  answers.
- Arabic and English UI strings in `messages/en.json` and `messages/ar.json`.
- New migrations are additive. Prompt changes are appended as new prompt versions, never
  overwriting admin edits.
- pgTAP, unit, e2e and `npm run check` pass before committing (AGENTS.md).

## Left to the builder

- How post parts are stored. For example: generic fields (`hook_ar`, `caption_ar`, `script_ar`,
  ...) plus the run's channel, or a parts map. It must keep old fields readable, and saving an
  edited report version must carry the posts through unchanged. The report editor doesn't edit
  posts today, and this change doesn't add that.
- The Word library (for example `docx`) and the exact document styling, within the brand-free
  rule the spreadsheet follows.
- The exact wording of each channel guide's tone text, within the table above.
- The posting weekdays for 1 or 2 articles a week.
- Whether the report-page download reuses `DownloadPanel` or a slimmer version of it.
