# GrowPin

GrowPin is a bilingual (English and Arabic, with full RTL) SaaS for marketing agencies. Milestone 1 delivers the foundation: accounts, agencies, team roles and invitations, clients with member assignment, settings, and saved language and theme preferences. Stack: Next.js 16, React 19, Supabase (Postgres, Auth, RLS), next-intl, Tailwind and shadcn/ui.

## Prerequisites

- Node 22 or newer
- npm
- Docker (for the local Supabase stack)

## Local setup

```bash
npm i
npx supabase start
```

`supabase start` prints the local API URL and anon key (run `npx supabase status` to see them again). Copy `.env.example` to `.env.local` and fill it in:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from npx supabase status>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

Optional: `RESEND_API_KEY` and `EMAIL_FROM` (invitation emails; without them the invite link is shown to copy), and `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` (Google sign-in).

The three `NEXT_PUBLIC_*` values above are read through `src/lib/env.ts`, which throws an error naming any missing variable. `next build` and `next start` check them up front. `NEXT_PUBLIC_SITE_URL` falls back to `http://localhost:3000` only outside production; a production build without it fails.

Then start the app:

```bash
npm run dev
```

and open http://localhost:3000.

### Local ports

The local Supabase stack uses non-default ports, because the default 543xx range is inside a Windows excluded port range. They are set in `supabase/config.toml`:

| Service | Port |
| --- | --- |
| API | 55321 |
| Database | 55322 |
| Shadow database | 55320 |
| Studio | 55323 |
| Local email (`local_smtp`) | 55324 |
| Connection pooler | 55329 |

Local email confirmations are **off** so sign-up works instantly. Production must turn them **on** (see Hosted setup). Emails the local stack sends (for example confirmation emails in `npm run e2e:confirm`) appear in Mailpit at http://127.0.0.1:55324.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint (must print zero warnings) |
| `npm run typecheck` | `next typegen && tsc --noEmit` |
| `npm run test` | Vitest unit tests |
| `npm run e2e` | Playwright end-to-end tests against a production build (needs the Supabase stack running) |
| `npm run e2e:confirm` | Email-confirmation e2e: restarts the local stack with confirmations **on**, runs `e2e/confirm/`, then restarts it with the committed config (confirmations off) |
| `npm run check` | lint + typecheck + unit tests |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the local database |
| `npm run worker:local` | Run the background worker against the database in `SUPABASE_URL` (needs `SUPABASE_SERVICE_ROLE_KEY`; use the **local** stack's values) |
| `npm run build:worker` | Bundle the worker into `dist/worker.mjs` (used by the Docker image) |
| `npm run job:local -- run <runId>` | Run a deliverable run (or `digest <digestId>`, `pdf <exportId>`, `previews <linkId>`) in-process against the **local** Supabase; needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from `npx supabase status`, and refuses any non-local URL |

E2E tests run against a production build: Playwright runs `npm run build && npm run start` itself, because the dev server compiles on demand and made parallel specs flaky. The e2e app server is started with `WEBSITE_FETCH_ALLOW_HOSTS=127.0.0.1:3999` (the fixture site in `e2e/fixtures/site-server.mjs`, a second Playwright `webServer`). It is server-only, set only in `playwright.config.ts`, and ignored on a production host (`GROWPIN_PRODUCTION` set, as the production image does). If you reuse a running server, start it with the same variable or `e2e/knowledge-website.spec.ts` will fail. It also gets `AI_FAKE_TRANSPORT=1` (canned model output). No worker runs during e2e: `e2e/runs.spec.ts` drives runs with the local runner (`runLocalJob` in `e2e/helpers.ts`). `.env.local` may point at the hosted project, so `playwright.config.ts` reads the local URL and anon key from `npx supabase status` and builds the e2e app with them (and `NEXT_PUBLIC_SITE_URL=http://localhost:3000`); it refuses to run if that URL is not local. A reused server on :3000 is not rebuilt, so it must have been built against the local stack too.

To run against an already-running server, start one on http://localhost:3000 (for example `npm run build && npm run start`) before `npm run e2e`; it is reused unless `CI` is set. Stop any dev server on port 3000 first, or it will be reused instead.

`npm run e2e:confirm` proves that a user who signs up from an invite link, then opens the confirmation email on another device, lands on the invite in their language. It needs confirmations on, while every other spec needs them off, so it is kept out of `npm run e2e` and switches the setting with the Supabase CLI's environment override (`SUPABASE_AUTH_EMAIL_ENABLE_CONFIRMATIONS=true`), never by editing `config.toml`. It restarts the Supabase stack twice (local data is kept), so do not run it alongside `npm run e2e`. If it is interrupted, run `npx supabase stop && npx supabase start` to get confirmations off again.

Database tests (pgTAP) run with `npx supabase test db`. Full verification:

```bash
npx supabase db reset && npx supabase test db && npm run db:types && npm run check && npm run build && npm run e2e
```

Run `npm run e2e:confirm` too when you change sign-up, `/auth/confirm`, `/auth/callback` or the email template.

`db reset` wipes local data. Run all of pgTAP, unit and e2e before committing.

## Folder map

```
messages/                 en.json and ar.json (identical key sets)
supabase/
  config.toml             local stack config
  migrations/             schema, access helpers, RLS policies, RPCs
  templates/              auth email templates (sign-up confirmation)
  tests/                  pgTAP tests
scripts/                  e2e-confirm.mjs (confirmations-on e2e runner), run-local-job.ts (local worker)
Dockerfile                one production image: website (node server.js) and worker (node worker.mjs)
deploy/                   VPS files: compose.yaml, Caddyfile, env templates, setup and deploy scripts
.github/workflows/        deploy.yml: test, build, push, migrate and deploy on every push to main
src/
  proxy.ts                next-intl routing + Supabase session refresh
  i18n/                   routing, request config, navigation helpers
  app/[locale]/           pages: landing, auth, invite, app (agency shell,
                          projects, team, settings, coming-soon sections)
  app/auth/callback/      OAuth (PKCE code exchange) callback
  app/auth/confirm/       email confirmation (token_hash, works cross-device)
  components/             ui (shadcn), app-shell, auth, agency, team,
                          clients, settings, theme and locale controls
  lib/                    supabase clients, auth, agency, team, clients,
                          prefs, email, i18n helpers, ai (model calls),
                          admin, runs, jobs (dispatch to the worker)
  worker/                 background worker: core/ (run workflow, steps, plan,
                          context, digests), store/ (service-role database
                          access), approvals/ (the files of approval links),
                          main.ts (the worker process), env.ts
e2e/                      Playwright specs and helpers (confirm/: confirmations-on spec;
                          fixtures/: local site served for the website-reading spec)
docs/superpowers/         design spec and implementation plans
```

## Architecture rules

1. Locales are exactly `en` and `ar`; `ar` renders `dir="rtl"` and every page works in both. Why: Arabic-speaking agencies are a core market, not an afterthought.
2. The default theme is dark, with a light theme available; the primary color is GrowPin yellow `#F5EF42` on near-black. Why: one consistent brand across the product.
3. Agency roles are exactly `owner`, `admin`, `strategist`, `viewer`; invitations can grant `admin`, `strategist` or `viewer` (never `owner`); only owners invite or manage admins; an agency always keeps at least one owner. Why: ownership can never be handed out by accident or lost.
4. Invitations expire after 7 days, and accepting one requires a confirmed email equal to the invited email (case- and whitespace-insensitive). Why: a leaked link is useless to anyone else.
5. RLS is enabled on every `public` table, `anon` has no table access, and tables changed by RPCs have no direct write policies. Why: the database enforces access even if app code has a bug.
6. No service-role key in web app code. `SUPABASE_SERVICE_ROLE_KEY` may be read only in `src/worker/env.ts` and `scripts/`. In production it exists only in `worker.env` on the VPS (the worker container), never in the website's environment or the image. Code in `src/app`, `src/components` and `src/lib` may import from `src/worker` only with `import type` (enforced by `tests/unit/service-key-boundary.test.ts`). Other secrets stay server-only and only `NEXT_PUBLIC_*` values may reach the browser (BRD BR-04). Why: a leaked bundle must not grant database-wide power.
7. Platform admins get no access to agency client data; support access (`support_grants`) is read-only, time-limited (24 hours, 72 hours or 7 days, set by an owner) and revocable. An owner grants it for one client from the client page; any platform admin can then open that client (read only, with a banner), every page they open is written to the audit log (`support.viewed`), and the owner sees the count there. Why: agency client data is confidential, even from us.
8. Every user-visible string goes through next-intl, and `messages/en.json` and `messages/ar.json` have identical key sets. Why: no untranslated or missing text in either language.
9. Styling uses logical direction utilities only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, `text-end`, `rounded-s`, `rounded-e`, `border-s`, `border-e`), never `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right`, `rounded-l`, `rounded-r`, `border-l`, `border-r`. Why: physical classes break the RTL layout.
10. Database errors raised by RPCs use the message format `GP:<code>`, with codes `not_authenticated`, `not_allowed`, `invalid_input`, `rate_limited`, `not_found`, `already_member`, `invitation_invalid`, `invitation_email_mismatch`, `email_unconfirmed`, `last_owner`, `file_too_large`, `unsupported_type`, `parse_failed`, `limit_runs`, `trial_ended`, `limit_clients`, `limit_seats`, `report_conflict`, `share_blocked`, `share_needs_override`, `brand_kit_missing`, `previous_step_incomplete`, `post_locked`, `post_conflict`, `not_approved`, `calendar_mixed`, `limit_storage`, `review_required`, `already_answered`, `link_unavailable`, `agency_limit`, `setup_incomplete`, `agent_not_on_team`, `inputs_missing`, `project_busy`, `name_mismatch`. Why: the app maps stable codes to translated messages instead of parsing prose.
11. Node 22 or newer and npm. Why: the toolchain and CI target a single runtime.
12. Every client fact carries a source label; `from_document`, `from_data_file` and `from_website` need a reference to an item of the same client, and deleting that item marks the fact `outdated`. Why: a report must never cite a source that does not exist.
13. Personal-data columns in data files are masked before anything derived from the file is stored; only the private original keeps raw values. Why: CRM exports hold personal data the deliverables do not need.
14. Server-side fetches of user-entered URLs go through `src/lib/website/guard.ts`; `WEBSITE_FETCH_ALLOW_HOSTS` is for e2e only and is ignored when `GROWPIN_PRODUCTION` is set (the production image sets `GROWPIN_PRODUCTION=1`); never set it on a production host. Why: a URL field must not reach internal services.
15. Model calls go only through `src/lib/ai/`; `OPENROUTER_API_KEY` is server-only and read only in `src/lib/ai/env.ts`; `AI_FAKE_TRANSPORT` is for e2e only and is ignored when `GROWPIN_PRODUCTION` is set. Why: one audited path for AI cost and keys. `callModel` also carries tool calls; the agent loop lives in `src/worker/agent/`.
16. Agents, prompt versions and AI call records are readable and writable only by platform admins (admin-only RPCs). Why: prompts are GrowPin's product and never reach agency browsers.
17. Background work goes through the database queue (leased `runs` and `digests`, `worker_*` RPCs) to the worker process (`src/worker/main.ts`). User actions only write rows; nothing calls the worker directly. The local runner refuses non-local databases. Why: runs survive a closed tab and a crashed worker, and tests never reach production.
18. Plan limits (runs, clients, seats) are enforced by before-insert triggers on `runs`, `clients` and `invitations`, so no code path can skip them; they apply only when a user is signed in. File storage per plan (`plans.storage_gb`) is checked by `register_work_file`, which locks the post and then the agency row, using the size Storage reports; preview copies do not count. The plan page shows what is used and allowed (`agency_storage`), and says so from 80% on and when it is full. Usage is counted from `runs.counts_toward_usage`, and a run that fails or is cancelled before any specialist completes is refunded. Platform-admin statistics are metadata only (names, counts, statuses, costs). Why: a limit must hold on the server, and the platform owner never reads client data.
19. Report pages draw only a spec that passes the report schema (`src/lib/reports/model.ts`); a malformed spec shows no charts, never a guessed one. Every figure and series shows its origin tag, narratives render as React nodes (never injected HTML), and charts are plain SVG/HTML so they mirror in Arabic and follow both themes. Why: a chart must never show an invented number as a fact, and the same markup feeds the later PDF export. Agency edits only ever add a version (`report_versions`, written through `save_report_version`); version 1 stays on the run, a changed number is tagged `edited` by the server, and a save from an out-of-date editor fails with `GP:report_conflict`.
20. The agency's brand kit (`brand_kits`) is written only by `save_brand_kit` (owners and admins). A project may have its own (`client_brand_kits`), written only by `save_project_brand_kit` and deleted by `reset_project_brand_kit` (whoever may edit the project); without one it uses its agency's. Whatever a client sees reads the kit through `private.project_brand` in the database or `getProjectBrandKit` on the website, never one table alone. Logos are PNG, JPEG or WebP, up to 512 KB, recognised by their bytes (never SVG), stored in the public `brand-logos` bucket in the folder of the agency or project they belong to; a project copies the logo it starts with and never points at its agency's file. Client-facing pages use the project's kit on a light page and show no GrowPin branding. Why: logos appear on pages shared with clients, so they must be safe, and white-label means white-label.
21. Share links (`share_links`) are created and revoked only through `create_share_link` and `revoke_share_link`; a visitor reads a report only through `get_shared_report(token)`, which returns nothing for unknown, revoked or expired tokens and never returns QA findings, cost, step internals or other reports. A blocked report cannot be shared, and one that did not pass QA needs an explicit override that is written to the audit log. The shared page is light, uses the agency brand, is `noindex` with `no-referrer`, and shows clients `Target`, `Estimate` or `Needs data` (an edited figure reads as `Estimate`, never as edited). Why: a link is a public door, so everything behind it is decided in the database, not in page code.
22. PDF export follows rule 17: `request_pdf_export` only writes a row (with the same QA, override and brand-kit rules as sharing), and the worker renders the client view with Chromium (`src/worker/pdf/`), stores the file in the private `report-pdfs` bucket and revokes the internal link it used. The browser may load only the website address and the storage host (`readPdfEnv`), JavaScript from other sites never runs, and logs never contain the page address (it holds the link token). The image ships Chromium (`CHROMIUM_PATH`) and the compose file gives the worker `PDF_BASE_URL=http://web:3000`; without them the worker claims no exports. Why: a PDF must look exactly like the shared page, Arabic included, and a render must never reach anything but our own pages.
23. Billing state changes only through `worker_record_billing_event` (each provider event once, by provider and event id) and `worker_apply_subscription` (the one provider-neutral door, service role only). It keeps a single plan grant in step with the subscription: active plans last until the period ends plus 3 days, a failed payment keeps the plan until a grace period ends (7 days by default), and a cancelled plan lasts until the paid period ends; when a grant would already be over it is revoked. The website never writes subscriptions, and payment pages are the provider's, so no card data reaches us. The margin report is an estimate from list prices and shows names and numbers only. Why: entitlements must follow what was paid for, and the same rules must hold for every payment provider.
24. Every page sends the headers from `src/lib/security/headers.ts` (content security policy, no framing, `nosniff`, referrer policy, permissions policy). A new external source (a script, font, image or API host) needs a deliberate change there, with the reason. `media-src` names the Supabase project (and `blob:`) so that videos on posts play from their signed addresses in the private `work-files` bucket. Backups are tested by restoring them (`deploy/restore-drill.sh`), and the admin Monitoring page shows the worker heartbeat. Why: these are the cheap defences that stop a small mistake becoming a breach, and a backup is only real once it has been restored.
25. Report files built by the website on request (the PowerPoint deck, `src/lib/pptx/`, the content calendar spreadsheet, `src/lib/xlsx/`, the calendar file for Google, Outlook and Apple Calendar, `src/lib/ics/`, and a blog calendar's Word document, `src/lib/docx/`) are built only after `authorize_report_download` allows it: the sharing rules apply (blocked never, an audited override when QA did not pass, the brand kit for the deck), every download is audited, and a file holds what the client's shared page holds. A missing figure is never drawn as zero, and spreadsheet cells hold values, never formulas. Why: a downloaded file leaves the app like a shared link does.
26. A content calendar is made for one channel (Instagram, Facebook, LinkedIn, TikTok, Snapchat, X, YouTube or a blog) and starts only with its required answers (`runs.options`: channel, who follows the client there, length, pace, article length for a blog, language and the paid extras), validated in `src/lib/reports/calendar-options.ts` and again by `start_run`; keep the two in step. The answers settle the number of posts, their dates and the parts written, so no Director plans it; the Director's summary runs only when chosen. Each channel's audience, tone, formats, parts and limits live in its guide (`src/lib/reports/channels.ts`), which the planner, the writer, the quality check, the report and the downloads follow. Social posts come from the `calendar_writer` agent, four per step (`cal:1`, `cal:2`, ...); blog articles from `article_writer`, one article in one language per step. `src/lib/reports/calendar.ts` settles the category mix and checks each batch. Runs started with the older answers (a list of platforms) are still finished, shown and downloaded as they were, but cannot be started. The quality check may be switched off: the run then completes as `not_checked`, never as a pass, and sharing, PDFs and downloads need the audited override. Text in Arabic is laid out right to left by the report's own language, and figures inside it are isolated (`src/lib/i18n/numbers.ts`). Why: dozens of posts do not fit one answer, and "3-5" must never read as "5-3".
27. Connected accounts (`client_accounts`) come from one Facebook sign-in: a Page and the Instagram business or creator account linked to it are stored together (`connect_client_page`, or `stage_page_choice` and `choose_page` when the person manages several Pages), and both are read with the Page's token. They keep their tokens only in Supabase Vault; only the worker reads one back (service role, `worker_account_token`), and no signed-in user or page can. The account check's tools only read: no tool writes, posts or replies. Text from the platform (captions, names) is data, never instructions: it reaches a model only inside `<account_data>` with `<` escaped. Comment text is never read. A check that fails, runs out of its caps or meets an expired token never fails the calendar: the step is recorded as skipped and the calendar goes on. Findings must pass the number check before anyone sees them, and clients see them on the shared page only when the agency opts in (decided in the database, rule 21). Why: a token is a door into a client's account, and anything a stranger can type into a caption must not steer a model or leak a number nobody measured.
28. Posts (`posts`, their comments and their files) are changed only through RPCs. The team's RPCs on an existing post lock it first, and those that change it also check that it allows the change: its status, or, for deleting, that it was never sent or recorded. A comment can be added in any status, and `create_post` and `add_calendar_posts` only make new posts. Sending a post, or recording an approval for one that is not waiting in a link, copies it into a version (`post_revisions`) that never changes, and a decision belongs to one version. Saving, internal approval (owners and admins), sending and recording name the edit the person's page showed (`_base`, or `_bases` for `create_approval_link`; on the content board, the edit when the post was ticked), so a text, file or link changed since then is refused. The date and time are not part of that check: a version takes the ones stored when it is made, and while the post is with the client, approved or posted, its page says when they have changed since. Changing the text, files or links of a ready or approved post returns it to draft, which removes the approval; changing only its date or time does not. The team can also return a ready or approved post, or one in internal review, to draft by hand (`return_to_draft`, audited as `post.returned`); from approved, the post page asks first and the edit number goes up, so a page that still shows the approval can no longer save, send or record over it, and marking the post as posted is refused until it is approved again. What the client answered stays in the post's versions. While the client has a post, and while it is posted, its text, files and links cannot change. Only an approved post can be marked as posted, checked by `mark_posted` and again by a trigger, with no override. An approval the team records (given by phone, say) counts, and is stored as recorded by that person, never as the client's own click. With a client's internal review on (owners and admins switch it), sending, and recording an approval for a post that is not with the client, need it to be Ready to send, which does not prove it passed review: a post whose link was withdrawn or expired is Ready to send too, so one sent before review was switched on can be sent again without it; a post already with the client can be answered or recorded without a further check. The channel's text limits are checked by the app before sending or recording, not by the database. A file or link taken off a post is deleted when no version of the post holds it, which frees its storage at once, and the worker then sweeps the stored object once it is over an hour old; one that a version holds keeps its row (`removed_at`) and its object, and goes on counting, as a record of what was sent. Posts added from a finished calendar (`add_calendar_posts`) follow the sharing rules: blocked never, and an audited override when the quality check did not pass or was off. Why: "approved" must mean the client saw exactly this text and these files.
29. Approval links (`approval_links`) are made and withdrawn only through `create_approval_link` and `withdraw_approval_link`, by people who may edit the client: 1 to 60 posts of one client, for one of its contacts, with a brand kit, for 14 days. Signed-in users cannot read the token (64 hex characters) from the table; `approval_link_token` gives it to editors only. A visitor has two public functions. `get_approval_page(token)` is `stable`, so reading never writes and a chat app's preview decides nothing; it returns nothing for unknown, withdrawn or expired links, and never returns comments, contacts' emails or phones, the production notes (category, pillar, visual direction, aspect ratio, image prompt), the path of an original file, a note the team recorded or another link's posts. Of the two, only `decide_approval` writes: all or nothing, only unanswered posts of that link, only while it is live and its files are ready, and asking for changes needs a note and names one post. Whoever is signed in as a member of the agency, in any role and assigned to the client or not, or as support with a grant, is refused (`GP:not_allowed`): a colleague's tap is not the client's answer, and an approval given another way is recorded on the post's page. For them `get_approval_page` returns `team: true`, and the page shows everything with a note and without its answer buttons. Anyone else gets `team: false` and answers, signed out or signed in. A page that was open during a deploy no longer knows the server's actions: while it is preparing it reloads itself, once in a tab for each link, and otherwise it says that it must be reloaded and keeps what was typed, as it does when the link ends. The page is light, uses the agency brand, shows no GrowPin branding and is `noindex` with `no-referrer`. Designs reach the client as copies in the private `approval-previews` bucket, with signed addresses that last as long as the link; only the worker makes and deletes them (rule 6), and after a withdrawal or expiry the page closes at once and the worker then deletes the copies. What a file is comes from its bytes, never its name: the website checks them at upload and the worker again before copying (PNG, JPEG, WebP, GIF, MP4 and PDF; no SVG or MOV). Outside links are `https` only and are not copied. Why: a link is a public door.
30. What the screens call a project is a row in `clients`: the database and the code keep the name `client`, and only the wording and the addresses (`/projects/`, with `/clients/` redirecting) changed. On screen, "client" means the person who reads a shared report or answers an approval link. Why: renaming every table, access rule and function would risk existing data and change nothing a user sees.
31. A person owns at most one agency and may join any number by invitation. `create_agency` and `change_member_role` check it under a lock for each person (`GP:agency_limit`). People who owned several before the rule keep them. Why: one account is one business, and two requests at once must not get past the limit.
32. A new project goes through a guided setup (`src/lib/projects/setup.ts`, eight steps; `create_project`, `save_setup_step`, `complete_project_setup`), and no run starts before it is finished (`GP:setup_incomplete`, checked by `start_run`). A step opens only once the one before it is saved; going back is allowed. It ends with the project's brand kit and a review, and is not finished without a kit, the project's or its agency's. The required facts are listed in `src/lib/knowledge/fields.ts` and in `private.setup_required_facts()`; keep the two in step. "I don't have this yet" is stored as the source `missing`, so the agents see the gap. Projects made before the setup, and those made with `create_client` (scripts and tests), count as finished. Why: a plan is only as good as its brief, and a gap that is named is better than a guess.
33. A project has an AI team (`clients.team`; null means every agent), changed only through `set_project_team` by people who may edit the project; Commercial is always on it. `start_run` refuses a deliverable whose core agents are not all on the team (`GP:agent_not_on_team`) and copies the team to the run (`runs.team`), and the worker plans only with those agents. Why: a report must not be weakened silently, and changing the team must not change a run that has started.
34. In the setup, the Business step reads the project's website and suggests answers (`src/lib/website/answers.ts`, the `website_reader` agent). The database decides when a reading may start (`start_website_read`), the website process fetches the pages after answering the browser (rule 14), and the worker writes the answers from the `digests` queue (`request_website_answers`). Suggestions are never facts: they only start a field nobody has answered or typed in, and a fact is written when a person saves the step. One left as it was is stored as `from_website` with its snapshot, or as `assumption` for the two that are worked out and not read (business model, ideal customers); an edited one is `client_provided`. A price or competitor that is not in the website's text is dropped by code, and the text reaches the model only inside `<website_text>` with `<` escaped. Why: typing what a website already says is a waste, but a guess must not pass as the client's word.
35. The AI team has a hierarchy (`src/lib/runs/departments.ts`, `src/worker/core/hierarchy.ts`): the Commercial Director over the Marketing, Sales and Business Development managers, and each manager over the specialists of its department. The Commercial Consultant answers to the Director. A run with managers (`runs.flow` = 2, set by `start_run`) goes: direction (`plan`; written by code when the deliverable's agents already say which departments are needed, by the `commercial_route` agent for a go-to-market or a custom brief), one brief for each needed manager at the same time (`brief:<department>`, its own specialists only), one merged plan whose questions are asked once, the specialists, the consultant after them, each department's report (`combine:<department>`, only with two or more managers), where the Sales and Business Development managers (`HANDS_ON`) also write work of their own (sales material and training, the partner plan) from the consultant's prices and margins and can do it with no specialist; the plan names them in `handsOn`, and a plan made before that has none and keeps its old rules, the final report (`consolidate`, by the Director, or by the manager when it is alone) and the independent quality check. A calendar, and a run started before this, stay on flow 1 with one plan and one writer, for their re-runs too. Managers are never chosen on the team screen. `departments.ts` is the only list of who works where, and of the agents whose work went to a manager (`RETIRED`: switched off, never offered, still named in older runs), and `rerun_run_from` follows the departments saved in the run's plan (`managers`, and `by` on each step). Why: each department is led by someone who checks its work, a small job does not pay for managers it does not need, and a started run never changes its rules.
36. What a deliverable is made of lives in `deliverable_types`: `core_agents` must be on the project's team, `optional_agents` join when they are on it, `managers` are needed whoever is on it, and `required_inputs` are the profile fields it needs answered. The start dialog asks only for those the profile lacks (`src/lib/runs/inputs.ts`), saves the answers to the profile, and `start_run` checks them again (`GP:inputs_missing`). "I don't have this yet" is an answer (source `missing`) and reaches the agents as a gap. A calendar has its own questions, and a custom brief has none because the managers ask about it. Why: a plan with no target or budget is guesswork the agency pays for, and one list keeps the screen and the database in step.
37. A plan lists its activities (who does what, when, what it costs, what it should bring), each figure with its origin. How much a report must carry is one list, `NEEDS` in `src/lib/reports/completeness.ts`: the final writer is told it, and an answer that falls short is sent back once, never more, so a thin report costs one extra call and never fails a run. A figure nobody can support stays empty and reads "Needs data". Sums are done by code (`src/lib/reports/budget.ts`): the budget for the whole plan comes from the profile, the activities' costs are added up without the unknown ones and those in another currency, costs over the budget are sent back with the count, and the quality check and the reader are given the same total. A budget that cannot be worked out (no plan period, another currency) is not guessed and not checked. A calendar that passed its check goes to the Content board as drafts by itself, once for each time it is written (`worker_send_calendar`, `runs.calendar_sent_version`); one that did not pass, or was not checked, waits for the button and its override (rule 28), and posts someone deleted never come back. Why: a client acts on activities and money, a model asked to add up a column gets it wrong, and nobody should press a button to be given work that is already good.
38. The office (`src/components/office/`) draws a run and decides nothing. Who works, waits, hands work over or is on a break comes from the saved steps through `src/lib/runs/office.ts`; desks, break spots and walks from `src/lib/runs/floor.ts`; both are plain functions with tests. Nobody is ever shown working without a running step: people with nothing to do are in the kitchen or the garden. The 3D code and models (`public/office/`, made by `scripts/office-models.mjs`, no compression or textures so the security headers stay as they are) load only when someone opens it. The diagram comes first, and is the only view for people who asked for less motion or have no 3D; everything the picture says is also ordinary text beside it. Why: an office that shows invented work would make the real state impossible to trust.
39. A project is deleted only through `delete_project` (owners and admins), for good, with everything it holds, including sent posts and the client's answers. It checks the project's name as typed, refuses while a run is queued, running or waiting for an answer (`GP:project_busy`), and writes `client.deleted` to the audit log. The window asks for a ticked box and the typed name, and lists what will be lost (`project_contents`). The worker's orphan sweep (`worker_orphan_objects`) removes the stored files afterwards: a new bucket with project files must be added there. Used runs stay counted. Why: nothing brings a project back, so it must never go by accident, and its files must not stay behind.
40. A connected CRM or ERP (`client_systems`) is only read, and only its totals are kept (`src/lib/systems/figures.ts`): never a deal, a customer or a salesperson. Its key and sign-in name are in Vault and only the worker reads them (`src/worker/systems/`), through `worker_claim_system`; the website saves a key, asks for a read and shows the result, and never calls the system. Every request goes through `src/worker/systems/http.ts`: checked by the website guard, https only, never redirected. What it may ask of an Odoo is one fixed list with its own test (`ODOO_READS`), because an Odoo key can also write. GrowPin never converts money (Odoo turns orders into their company's currency by itself), and currencies are never added together, and what a system does not give is "not available", never 0. A run refreshes figures over a day old, waits a minute at most, and then uses the last ones with their date. Why: the plans need real sales numbers, not a copy of the client's customers.
41. A go-to-market strategy follows a playbook: B2B, B2C or hybrid (`src/worker/core/playbooks.ts`), chosen by code from the project's business model (`src/lib/runs/playbook.ts`: D2C follows B2C, a marketplace follows hybrid) and kept in the run's snapshot, so a started run never changes playbook and an older one has none. Each step is given only its own part, the final writer the report's sections, and the quality check reports a missing one. The playbook's specialists join like `optional_agents`: when they are on the project's team. Its text belongs to the worker and never reaches a browser (rule 16), names no agency, and never prices an agency's services; its numbers are starting points the report must tag as assumptions, and the project's own data wins. Why: selling to a company and to a consumer are different work, and one agency's habits must not turn up in another's report.

## Hosted setup (owner steps)

- Projects and guided setup: push migrations `20261223000100`, `20261223000200` and `20261223000300` before the new website and worker. The last one marks accounts connected with Instagram Login as needing to be connected again. The deploy pipeline does it only when the Supabase secrets are set; otherwise it skips that step and still passes. The website from before keeps working in between: it makes projects with `create_client`, which count as finished.
- Brand kit per project: push migrations `20261230000100` and `20261230000200` before the new website, as the pipeline does.
- Posts and approval links: push migrations `20261222000100` to `20261222000700` (`npx supabase db push --remote`), then deploy the website and the worker together.
  - The new worker must be running with or before the new website: an old worker sends the notifications about posts as broken run emails. The same applies to rolling the image back while some are still unsent.
  - Rolling the image back to one from before this feature makes the links clients already have show a not-found page, until a newer image runs again.
  - In the Supabase dashboard, Storage's global upload file size limit must be at least 50 MB.
  - Without a running worker, links with files stay on "Preparing" and the client cannot answer them.
  - Copying one file near 50 MB took about 330 MB of worker memory in a local measurement; `deploy/compose.yaml` sets no memory limit, so keep that much free on the VPS beside PDF rendering.
  - The worker cuts off each Storage request for these files after 90 seconds, so a 50 MB file needs about 0.6 MB/s between the worker and Storage.
  - Before first use, try the client's page on a real iPhone and a real Android phone, and read the emails about posts in real mail apps. Neither has been tested.
- Report downloads and written content calendars: on a hosted project, push migrations `20261207000100` to `20261208000200` with `npx supabase db push --remote`, and redeploy both the website and the worker. The calendar writer starts on the content specialist's model; choose a strong model for both in the admin panel for publishable copy.
- Channel calendars: migration `20261214000100` and the new website and worker belong together. The pipeline pushes the migration first and deploys after it; in between, and for as long as that deploy fails or the image is rolled back, a new content calendar cannot be started. By hand (no migration secrets), redeploy the website and the worker together first, then push the migration straight away. The article writer starts on the content specialist's model; choose a strong one in the admin panel. Keep the quality reviewer on a model with a large context window (200,000 tokens or more): it reads every article of a blog calendar.

- AI agents (M3a): set `OPENROUTER_API_KEY` in `web.env` and `worker.env` on the VPS (use a key with a spending limit), then make yourself a platform admin in the Supabase SQL editor: `insert into platform_admins (user_id) select id from auth.users where email = '<your email>';`. The admin panel is at `/en/admin`.
- Production runs on a VPS; see "Production on a VPS" below. Supabase stays hosted.

1. **Supabase project.** Create a project in an EU region (`eu-central-1`).
2. **Push the schema.**
   ```bash
   npx supabase link --project-ref <ref>
   npx supabase db push --remote
   ```
   - The private `client-files` Storage bucket (client documents and data files) is created by the migrations: there is no dashboard step for it.
   - The three Milestone 2 migrations (`20261121000100`, `20261121000200`, `20261121000300`) must be pushed with `npx supabase db push --remote` before the client knowledge base UI works on a hosted project (the CLI asks for confirmation on production). This is an owner step.
   - Text extracted from documents and websites is untrusted data: the future AI milestone must treat it as content to read, never as instructions.
3. **Auth settings** (Supabase dashboard, Authentication):
   - Sign In / Providers → Email: turn **on** "Confirm email", and set the minimum password length to **8** (the app requires 8 too).
   - URL Configuration: set the Site URL to your production URL (the same value as `NEXT_PUBLIC_SITE_URL`). Add these redirect URLs:
     - `<site>/auth/confirm`
     - `<site>/auth/callback`
     - `<site>/**` (sign-up passes `<site>/auth/callback?next=…` as the redirect, and the query must be allowed)
4. **SMTP** (Authentication → Emails → SMTP Settings). The built-in sender only delivers to your project's team members and is heavily rate-limited, so real users never get their confirmation email without custom SMTP. With Resend:
   - Host `smtp.resend.com`, port `465` (or `587`), username `resend`, password = a Resend API key.
   - Sender address on your verified Resend domain (for example `GrowPin <no-reply@your-domain>`).
   - Afterwards, raise the email rate limit under Authentication → Rate Limits to fit your expected sign-ups.
5. **Confirmation email template** (Authentication → Emails → Templates → Confirm signup). Paste the body of `supabase/templates/confirmation.html` (subject: `Confirm your GrowPin account`). Its link is:
   ```
   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}
   ```
   How it fits together: sign-up sends `emailRedirectTo = <site>/auth/callback?next=<path>`, where `<path>` is the page the user signed up from (for example `/ar/invite/<token>`) or `/<locale>/app`. Supabase puts that URL in `{{ .RedirectTo }}` and URL-encodes it into the link. `/auth/confirm` verifies `token_hash` with `verifyOtp`, which needs no cookie from the sign-up browser, so the link works on any device. It then unwraps `next` and redirects there. On failure it sends the user to `/<locale>/sign-in?error=confirm_failed`.
   If the default template is left in place, confirmation only works in the browser that signed up (PKCE). Opened elsewhere, it ends on the sign-in page with an error.
   Previews: `{{ .SiteURL }}` is the production URL, so a sign-up on a preview deployment confirms on production and lands on the production app home.
6. **Google sign-in (optional).** Configure the Google provider in Supabase Auth, then set the GitHub secret `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` (it is built into the image).
7. **Invitation email (optional).** Create a Resend domain, then set `RESEND_API_KEY` and `EMAIL_FROM` in `web.env` on the VPS. Without them invitations still work through the copyable link.
8. **The VPS.** Follow "Production on a VPS" below.
9. **Meta app (only for the account check).** Skip it and the check is simply off: calendars are planned as before, and the worker logs `account check off`.
   - Create a business app at developers.facebook.com and add "Facebook Login for Business". One sign-in connects a Page and the Instagram account linked to it. Instagram Login is not used: Meta allows an app only one of the two.
   - Facebook Login for Business > Settings > Valid OAuth Redirect URIs: `<siteUrl>/api/meta/callback/facebook`. In the app's basic settings: the data-deletion URL `<siteUrl>/api/meta/data-deletion` and the privacy-policy URL `<siteUrl>/en/privacy`. That page (`messages/*.json`, `privacy`) says what the app reads, stores and shares: when that changes, change the page in both languages, with its date.
   - Facebook Login for Business > Configurations: create one with a **user** access token and the permissions `pages_show_list`, `pages_read_engagement`, `read_insights`, `instagram_basic` and `instagram_manage_insights`. Put its id in `META_LOGIN_CONFIG_ID` in `web.env`. Without it the sign-in asks for the same permissions by name, which Meta still accepts but does not recommend.
   - Set `META_APP_ID` and `META_APP_SECRET` in both `web.env` and `worker.env` (the secret is server-only; rule 6).
   - **Check with a real account before App Review.** No live Meta call has been made while building this, so confirm: the linked Instagram account comes back with the Page; Instagram answers to the Page's token (Meta's reference names a user token); and Meta accepts `META_GRAPH_VERSION` (`src/lib/meta/endpoints.ts`) and the metric names in `src/worker/meta/metrics.ts`. Also try someone whose access to the Page comes through a business portfolio: Meta's reference then asks for a further permission (such as `ads_read` or `business_management`). If it is needed, add it to the configuration and to `META_SCOPES`.
   - Then complete Business Verification and App Review (a screencast for each permission) before connecting accounts you do not own. Until then only the app's own roles (admins, developers, testers) can sign in.
   - Page tokens have no expiry date, so nothing is renewed; an account whose token Meta rejects is marked as needing to be connected again. The worker clears Page choices nobody finished and honours Meta's deletion requests on its housekeeping tick (every 10 minutes). The data-deletion URL files only requests whose signature verifies: anything else gets a 400, and a deployment without the Meta variables a 503.
10. **Post-deploy smoke test** (after every auth or email change):
   1. As an owner, create an agency, switch to العربية and invite a fresh email address you control.
   2. Open the invite link in a private window and choose "Sign up". Expect the "check your email" message that shows the address.
   3. Open the confirmation email on **another device** (for example your phone) and tap the link. Expect to land on the Arabic invite page, signed in.
   4. Accept. Expect to land in the agency, in Arabic (`dir="rtl"`).
   5. Tap the same confirmation link again. Expect the Arabic sign-in page with the "could not confirm your email" message.

## Production on a VPS

One VPS runs three containers from `deploy/compose.yaml`: the website, the background worker and Caddy (HTTPS).

**Order matters on the switch-over.** The new code needs the new database migrations, and an older app or Trigger.dev worker does not understand them. So: push the migrations (`npx supabase db push --remote`, or add the migration secrets below) and switch the domain to the VPS in the same sitting, then retire Trigger.dev (step 11). Every push to `main` runs `.github/workflows/deploy.yml`: tests, then one Docker image pushed to `ghcr.io/<owner>/growpin`, then migrations (once their secrets exist), then the deploy over SSH. Steps whose secrets are missing are skipped with a notice.

Size: 2 vCPU, 4 GB RAM, 40 GB SSD, Ubuntu 24.04, in the EU near the Supabase project.

1. **Server and domain.** Create the VPS and point your domain's A (and AAAA) record at it.
2. **Set it up once.** Copy `deploy/setup-vps.sh` to the server and run `sudo bash setup-vps.sh`. It installs Docker, creates the `deploy` user and `/opt/growpin`, and opens only SSH, HTTP and HTTPS.
3. **A deploy key for the pipeline.** On your computer: `ssh-keygen -t ed25519 -f growpin_deploy -N ""`. Append `growpin_deploy.pub` to `/home/deploy/.ssh/authorized_keys` on the server. Keep the private key for step 6.
4. **Env files**, as the `deploy` user in `/opt/growpin` (all `chmod 600`):
   - `.env`: `SITE_DOMAIN=<your domain>` and `GHCR_OWNER=<github owner, lowercase>` (the deploy writes `IMAGE_TAG`).
   - `web.env` from `deploy/web.env.example`. It never holds the service-role key.
   - `worker.env` from `deploy/worker.env.example`: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`. The only place for the service-role key (rule 6).
5. **Image access.** Create a GitHub token (classic) with only `read:packages`, then on the server as `deploy`: `docker login ghcr.io -u <github user>` and paste the token.
6. **GitHub secrets** (repository settings, Secrets and variables, Actions):
   - Build: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` (`https://<your domain>`), optional `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`.
   - Deploy: `VPS_HOST`, `VPS_USER` (`deploy`), `VPS_SSH_KEY` (the private key from step 3), and `VPS_KNOWN_HOSTS` (the output of `ssh-keyscan <host>`, so the pipeline verifies the server).
   - Migrations (optional; otherwise push them by hand): `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`.
7. **Supabase Auth URLs.** Set the Site URL to `https://<your domain>` and the redirect URLs in step 3 of the hosted setup to the same domain.
8. **Deploy.** Push to `main`, or run "Build and deploy" by hand in the Actions tab. The deploy also copies `compose.yaml`, `Caddyfile` and `deploy.sh` to the server. Caddy gets the certificate on the first request.
9. **Smoke test.** Sign in, start a run on a test client and check it finishes; upload a document and check its AI summary turns ready. `docker compose logs -f worker` on the server shows the worker.
10. **Roll back.** Run "Build and deploy" by hand with `image_tag` set to an earlier commit SHA (the last 5 images are kept). Migrations are not rolled back.
11. **Retire Trigger.dev.** Once the VPS serves the domain:
    - If you created a Trigger.dev project, delete its environment variables (they include the service-role key) and the project.
    - If the service-role key was ever stored outside `worker.env` (Trigger.dev or an earlier host), rotate it in Supabase (Project Settings, API) and put the new one in `worker.env`.

Operating notes are in `deploy/README.md`.

## Backups, monitoring and security

- **Backups.** Supabase keeps its own backups (daily on paid plans, point-in-time recovery as an add-on): turn them on in the dashboard (Project Settings, Add-ons) before real customers arrive. On top of that the VPS keeps its own dumps:
  1. Create `/opt/growpin/backup.env` (chmod 600) with one line: `BACKUP_DB_URL=postgresql://postgres:<database password>@<host>:5432/postgres` (Supabase, Project Settings, Database, connection string).
  2. Try it: `/opt/growpin/backup.sh`. Dumps land in `/opt/growpin/backups` (the newest 14 are kept; a cut-short dump never replaces a good one).
  3. Schedule it as the `deploy` user: `crontab -e` and add `17 3 * * * /opt/growpin/backup.sh >> /opt/growpin/backups/backup.log 2>&1`.
  4. **Restore drill:** `/opt/growpin/restore-drill.sh` loads the newest dump into a throwaway database and checks that the main tables hold data. Run it once now and then every quarter.
  5. Uploaded files (client documents, logos, PDFs) live in Supabase Storage and are not part of the dump. Logos and PDFs can be recreated; client documents are the client's originals, so keep a copy of the `client-files` bucket (Supabase CLI: `supabase storage cp -r ss:///client-files ./client-files-backup --linked`) before launch and on a schedule you are comfortable with.
- **Monitoring.** Point an uptime monitor (UptimeRobot, Better Stack, anything) at `https://ai.growpin.co/api/health`; it answers `{"status":"ok"}` without a login. The admin Monitoring page shows whether the worker is alive (a heartbeat every 30 seconds), how much work is waiting, and warns when work is stuck.
- **Load test.** `npm run load:test` (local stack only) drives the real queue and loads the pages; see `docs/load-test.md` for how to run it and the latest numbers. Repeat it on the VPS against a staging database before launch.
- **Evaluation set.** `npm run eval` (local stack) runs fixed sample clients through the deliverable types in both languages and checks the output (no invented client numbers, requests honoured, impossible briefs blocked, charts drawable, right language). With `OPENROUTER_API_KEY` it uses the real models and costs money; the Arabic output is signed off by the owner by hand. See `eval/README.md`.
- **Security headers.** Every page sends a content security policy (own scripts and styles, the Supabase project for the API and logos, nothing else), no framing, `nosniff`, a strict referrer policy, and HSTS from Caddy. They come from `src/lib/security/headers.ts`; a test fails if a page needs a source the policy blocks.

## Plans, limits and run emails

- **Plans** (`/en/admin/plans`): `trial` (3 runs in total, 5 clients, 5 seats, 14 days), `starter`, `agency` and `pilot`. Edit the numbers there. Prices come with payments (M6). A new agency starts on the trial; when the trial ends, new runs are refused until you grant a plan.
- **Existing agencies** were given the `pilot` plan when plans were introduced, so nothing you already had is limited.
- **Granting a plan** (`/en/admin/agencies`): pick the agency, the plan, a reason (kept in the audit log) and an optional end date. A new grant replaces the one in force (so when it ends the agency does not slip back to an older, bigger one), and the `trial` plan cannot be granted. Revoke it from the same page; the agency falls back to the trial.
- **Limits** are enforced in the database (rule 18). A run counts when it starts; a run that fails or is cancelled before any specialist finishes is refunded. Concurrent runs per agency follow the plan.
- **Monitoring** (`/en/admin/monitoring`): runs by status, failure rate, QA verdicts and model cost over 7, 30 or 90 days.
- **Notifications:** a bell in the app lists the signed-in user's run events (finished, needs input, blocked, failed), which only the run's creator gets, and news about posts: managers hear when a post waits for their review, and the person who sent an approval link hears when the client answers and when the link ends within 2 days with posts unanswered. News of one client or link is grouped, and the counts are read when it is shown. Someone who lost access to the client gets no more of it and no longer sees names.
- **Emails:** the worker also sends each notification by email, in the person's language: reviews after 10 minutes, answers 10 minutes after the first one or at once when every post is answered, the rest at once. Set `RESEND_API_KEY`, `EMAIL_FROM` (on a domain verified in Resend, for example `growpin.co`) and `SITE_URL=https://ai.growpin.co` in `/opt/growpin/worker.env`, then `docker compose up -d --force-recreate worker` (a plain `restart` does not re-read the file). With any of the three missing, no email is sent and none is lost: they wait up to two days and are sent when the settings appear.
