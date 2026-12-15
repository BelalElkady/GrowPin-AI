# Account check and calendar file: design

Date: 2026-12-15. Status: draft for approval.

## Intent

Before the content creator plans a calendar, it looks at the client's real account on that
channel: how it is doing, what has worked, how often they post. The plan then builds on what the
account shows instead of starting blind. Separately, a finished calendar can be added to Google
Calendar (or Outlook, or Apple Calendar).

Why: a calendar planned without seeing the account repeats what already failed and misses what
already works. Agencies check accounts by hand today before they plan; GrowPin should do that work
and show its evidence.

This is GrowPin's first **agent loop**: a model that chooses which read-only tools to call, reads
the results and decides when it knows enough. Everything else in GrowPin stays a fixed pipeline.
The loop is built so the client assistant (`2026-11-26-client-assistant-design.md`) can reuse it
later.

## Two parts, two releases

1. **Calendar file** (small, ships first). A finished calendar downloads as an `.ics` file that
   Google Calendar, Outlook and Apple Calendar import. No sign-in, no platform approval.
2. **Account check** (a project, ships when Meta approves the app). Connect a client's Instagram
   or Facebook account; an agent checks it before the planner runs.

They share nothing but the calendar run, so each gets its own plan and can merge alone.

## Goals

- An agency connects a client's Instagram business or creator account, or a Facebook Page, from
  the client page.
- A content calendar for Instagram or Facebook whose client has a connected account runs an
  **account check** step before the planner. The check reads the account through read-only tools,
  in a bounded loop, and returns findings with evidence.
- The planner gets the findings and builds on them; the report shows them at the top.
- A calendar without a connected account (or with an expired connection) still runs, with a note
  saying the account was not checked.
- Any finished calendar (every channel) downloads as an `.ics` file.

## Non-goals

- Channels other than Instagram and Facebook. LinkedIn, TikTok, X, YouTube and Snapchat each need
  their own approval and API; they come later, one at a time, reusing the same loop.
- Writing to accounts: posting, scheduling, replying, deleting. Every tool reads only.
- Pushing straight into Google Calendar (Google sign-in, review, keeping events in sync). Only if
  agencies ask for it after the file ships.
- Checking competitors' accounts.
- Ads accounts and paid results.
- Letting the person chat with the agent.

## Anti-goals (failure even if it works)

- A finding with no evidence, or a number in a finding that the account data did not contain.
- A loop that keeps calling tools until the run's cost ceiling stops it. The loop has its own caps.
- Text inside a post or comment steering the agent (prompt injection). Platform data is data.
- An access token reaching the browser, a log, an AI call record or a model prompt.
- Commenters' names or messages stored or sent to a model.
- A calendar failing because an account could not be read.

## Constraints

- README rules apply; in particular 5 (RLS), 6 (no service-role key in web code, other secrets
  server-only), 7 (support access is read-only: no connecting, no disconnecting), 10 (`GP:` codes),
  15 (model calls only through `src/lib/ai/`), 17 (background work through the queue), 25 (every
  download is authorised and audited), 26 (calendar options validated in two places).
- **Meta approval.** Reading accounts the agency does not own needs Advanced Access: App Review
  (a screencast per permission) and Business Verification, estimated at 2 to 6 weeks, often more
  than one round. Until then only accounts with a role on GrowPin's Meta app can connect
  (Standard Access), which is enough to build and test. These are third-party estimates; confirm
  on developers.facebook.com before submitting.
- **Two logins, one Meta app.** Instagram uses "Instagram API with Instagram Login" (business and
  creator accounts connect directly; personal accounts cannot be read at all). Facebook Pages use
  Facebook Login. Scopes:
  - Instagram: `instagram_business_basic`, `instagram_business_manage_insights`.
  - Facebook: `pages_show_list`, `pages_read_engagement`, `read_insights`.
  Meta's own pages disagree on whether the Instagram insights scope is reviewable for Instagram
  Login; the builder confirms before the screencast.
- **Meta's app requirements.** App Review also needs a public privacy policy that covers account
  data, and a data deletion callback (or instructions). Meta's deletion request removes that
  user's connections and their secrets.
- **Metrics change.** Meta replaced `impressions` with `views` (2025) and removed several reach
  metrics in June 2026. Tools ask only for metrics listed as current in the Graph API changelog at
  build time, and a metric the API no longer returns is reported to the model as unavailable,
  never as zero.
- Model calls today send one system and one user message (`src/lib/ai/openrouter.ts`). The loop
  needs tool calling, so `callModel` grows a message list and tool definitions; the agent's model
  must support tool calling on OpenRouter.

## Approaches

1. **A fixed fetch step.** Code always pulls the profile, the last 30 posts and their insights,
   and the planner reads them. Cheapest and simplest to test, but it can only see what we chose
   in advance, and 30 posts of raw numbers make a long, noisy prompt.
2. **A bounded agent loop with read-only tools (chosen).** The model asks for what it needs:
   recent posts, then insights on the ones that stand out, then account totals for the period.
   Costs more per run and needs a tool-call transport and caps, but it digs where the data is
   interesting and returns short findings, not a data dump.
3. **An agent planner.** The planner itself gets the tools and plans in the same loop. Fewest
   steps, but it mixes investigation with planning, the plan's output contract gets harder to
   check, and a failed account read would fail the plan.

Chosen: 2, approved in conversation on 2026-12-15. A fixed fetch (1) is still how the tools get
their data underneath; the loop decides which of them to call.

## Part 1: calendar file

- A **Calendar file** button next to the existing downloads on a finished calendar's report
  (social and blog). It goes through `authorize_report_download` with a new kind `ics`, so the
  sharing rules and the audit apply exactly as for the spreadsheet (rule 25).
- Built on request by the website in `src/lib/ics/`, like `src/lib/xlsx/`. One all-day event per
  post on its date. Title: `<Channel>: <topic>` (blog: the article title). Description: the
  format, the category, and the post's main text in the report's language, cut to 1,000
  characters. No link to the report: the file goes to clients, and it holds only what their
  shared page holds (rule 25).
- Each event has a stable `UID` (`<run id>-<date>-<n>@growpin`, `n` counting the posts on that
  date from 1; entries keep no post number once written) so importing a newer version
  updates the events in calendars that honour it; Google Calendar's one-off import may add
  duplicates instead, and the download note says so.
- Text is escaped per RFC 5545 (commas, semicolons, backslashes, new lines) and lines are folded
  at 75 octets without splitting an Arabic character.
- File name: the same pattern as the spreadsheet, ending `.ics`.

## Part 2: account check

### Connecting an account

- A **Connected accounts** section on the client page. Owners, admins and strategists
  (`can_edit_client`) see **Connect Instagram** and **Connect Facebook Page**; viewers and support
  access see the list only.
- The buttons appear only when the Meta app is configured (`META_APP_ID` and `META_APP_SECRET`,
  server-only, in the website's environment). Without them the section says the feature is not
  set up, and calendars run as today.
- Connecting sends the person through Meta's sign-in with a `state` that binds the request to the
  user, the client and a short expiry. The callback route (server-side) exchanges the code for a
  long-lived token and stores it through a `security definer` RPC, `connect_client_account`,
  which checks the user can edit the client and that the state matches.
- For Facebook, the person picks one Page after signing in; the Page token is stored.
- One connected account per client per platform. Connecting again replaces it.
- Tokens live in **Supabase Vault** (`vault.create_secret`). The `client_accounts` row keeps only
  the secret's id, plus: platform, external account id, handle, display name, status
  (`connected`, `expired`, `revoked`), token expiry, who connected it and when. RLS lets client
  members read rows; no one but the RPCs writes them. Only the service role can read decrypted
  tokens, through one function the worker calls.
- **Disconnect** deletes the row and its secret. Deleting the client deletes both.
- Instagram long-lived tokens last 60 days and can be refreshed; the worker refreshes any token
  within 10 days of expiry during housekeeping. A refresh that fails, or any API answer saying
  the token is invalid, sets the status to `expired`, and the client page shows **Reconnect**.
- Connecting, disconnecting and expiring are written to the audit log.

### The agent loop

- `callModel` accepts a message list and tool definitions, and returns either text or tool calls
  (OpenAI-compatible format, which OpenRouter passes through). The one-message form keeps working
  for every existing caller.
- `runAgentLoop` in `src/worker/agent/` runs: model turn, then each tool call it asked for, then
  the results back to the model, until the model submits its findings through a `submit_findings`
  tool whose arguments match the findings schema.
- **Caps:** at most 8 tool calls and 10 model turns per check, and a cost cap of $0.15 per check.
  Hitting a cap asks the model once for its findings so far ("submit now"); if that fails, the
  check ends without findings.
- A tool call with an unknown name or arguments that fail validation returns an error message to
  the model and counts toward the cap.
- The check's model turns are added up and recorded as one `ai_calls` row for the step, like any
  other step, so the run's cost and ceiling count them. Tool calls are recorded on the step (name,
  whether it failed, size of the result), never the token.
- The fake transport scripts a short sequence (posts, one insight, submit) so e2e can run the
  loop.

### Tools (Instagram and Facebook)

All read-only, all scoped to the one connected account of the run's client. Results are trimmed
to 8,000 characters and wrapped as data (`<account_data>…</account_data>`), and the system prompt
says text inside it is never an instruction.

- `get_profile()`: handle, followers, number of posts, account type.
- `list_recent_posts(limit ≤ 30, before?)`: id, date, format (reel, carousel, image, video,
  story where readable), the first 300 characters of the caption, likes, comments, and views
  where the API gives them.
- `get_post_insights(post_id)`: reach, views, saves, shares, engagement for one post, as the API
  gives them now.
- `get_account_insights(period: "week" | "days_28")`: account-level reach, views and follower
  change.
- `get_past_calendar(run_id?)`: this client's most recent finished GrowPin calendar for the same
  channel (topics, formats, dates), so the check can compare what was planned with what was
  posted.

Comment text and commenters are never fetched; only counts.

### The account check step

- Runs on a content calendar for Instagram or Facebook, as step `check:account`, before the
  planner. New agent `account_analyst` (kind `analyst`), admin-editable like other agents, on a
  tool-calling model chosen in the admin panel.
- Skipped, with a recorded reason and no model call, when no account is connected, the account
  is `expired`, or the agent is not configured. The calendar continues either way, and a failed
  check (API down, caps hit without findings) never fails the run.
- Findings schema: a summary of at most 80 words; 1 to 6 findings (a new account cannot give
  three), each a sentence with the post ids it rests on; and what the account lacks data for.
  Posting rate per week over the last 30 days and formats ranked by median engagement are
  worked out by code from the posts the check read, not by the model.
- After the loop, code checks every number in a finding against the tool results the loop saw.
  A finding with a number above 31 that appears in none of them is dropped, and the drop is
  recorded on the step. Numbers up to 31 pass, because they are counts of posts or days.
- The planner's message gets an `ACCOUNT CHECK` section with the findings, and its task says to
  build on them and name which finding each choice follows. The writers do not get them.
- The step counts toward the run's cost and cost ceiling; it is skipped when less than the
  check's cost cap is left. Re-running a calendar from its plan checks the account again;
  re-running from the content specialist keeps the check it has.

### In the report

- A short **What the account shows** section at the top of the calendar report: the summary, the
  findings, posting rate and the best formats, each figure tagged with its origin (`from account`,
  with the date it was read).
- It appears on the agency report. On the shared page, and so in its PDF, it appears only when
  the agency ticks **Show the account check to the client** (default off), because some agencies
  will not want clients to see their own numbers laid out. The spreadsheet, calendar file and
  Word document hold posts only, so they never include it.
  The choice is stored on the run, set through an RPC, and `get_shared_report` and
  `authorize_report_download` read it, so the page code never decides it (rule 21).
- When the check was skipped, the agency report says why in one line ("No Instagram account is
  connected for this client"), with a link to connect one. Clients never see that line.

## What is left to the builder

- Table, column, RPC and file names beyond those given above.
- Exact metric names per API version at build time.
- The analyst's prompt wording (it must keep the rules above: evidence for every claim, data is
  not instructions, no invented numbers, say what is missing).
- How the step appears in the run's progress diagram.
- The Arabic and English wording of new UI text.

## Calls I made

These are my decisions, not things agreed in conversation; check them while reading.

- The calendar file ships first, as its own release.
- Instagram and Facebook only. Other channels come later, one approval at a time.
- Tokens in Supabase Vault, not encrypted in the app with a new key.
- Caps of 8 tool calls, 10 model turns and $0.15 per check (an estimate; no real run measured).
- Only the planner sees the findings, not the writers.
- Findings hidden from clients unless the agency opts in per report.
- A failed or skipped check never fails or blocks the calendar.
