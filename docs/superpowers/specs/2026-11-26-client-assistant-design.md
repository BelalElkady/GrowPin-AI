# Client Assistant, Design

Date: 2026-11-26. Status: for the owner's approval (reviewed once by a builder; owner answered three
questions, marked "owner").

## 1. Intent

An agency user looking at one client can ask a question in plain words and get a short answer
grounded in what GrowPin already knows about that client: its profile facts, its documents and
data files, its website, and its finished reports. "Why does the plan favour Meta?", "Summarise
this report for the client", "What do we still need to know?" Today the only way to get at this is
to read the client page and the reports yourself.

It comes from a review of a competitor's demo, where an assistant panel with suggested questions
made the product feel helpful. Ours is narrower on purpose: one client at a time, every claim
cited, the same honesty about sources that reports have (README rules 12 and 19).

## 2. Goals, non-goals, anti-goals

Goals
- Ask a question about one client from that client's page or one of its report pages.
- Answers in the question's language (Arabic or English), with citations to the client facts,
  documents, data files, website and reports they rely on.
- A shared history per client, visible to everyone who can see the client.
- Costs logged like every other AI call; a per-plan daily allowance so a loop or a bored user
  cannot run up a bill.

Non-goals (this version)
- Agency-wide questions ("what is late?"). The dashboard covers most of that.
- Streaming answers word by word. Answers arrive whole, usually in 5 to 15 seconds.
- Acting on the answer (editing facts or reports from the panel).
- Showing questions or answers on shared client pages or in PDFs.
- A per-purpose breakdown of AI costs in the admin statistics (the new calls are included in the
  existing totals).

Anti-goals (a failure even if it works)
- An answer that states client numbers with no source and does not say so (5.3 step 5).
- An answer that cites a source that was never given to the model (5.3 step 4).
- The assistant's prompt reaching an agency browser, by any route: not through an RPC (approach C)
  and not printed by the model into an answer (5.3 step 6).
- A viewer (read-only role), or an agency whose plan has ended, spending AI money.

## 3. Approaches considered

- **A. Through the queue (chosen by the owner).** Asking writes a row; the worker answers it with
  an admin-managed prompt, as it does for runs and digests. Keeps prompts admin-only (rule 16),
  model calls in `src/lib/ai/` (rule 15) and background work in the queue (rule 17). Costs a new
  table, RPCs and a worker job, and answers are not instant.
- **B. Answer from the website directly.** Prompt in code, streamed answers, much faster to build.
  Rejected: the prompt could not be edited in the admin panel and it breaks rules 16 and 17.
- **C. A security-definer RPC that hands the web server the prompt.** Rejected: any signed-in
  browser could call the same RPC with the public key and read the prompt.

## 4. Constraints

- Rules 6, 7, 15, 16, 17, 18 and 24 as written. The worker holds the service-role key; the website
  only writes rows through RPCs and reads through RLS.
- Rule 13: the model sees only what the knowledge base stores in safe form (masked data-file
  summaries and previews, document text or digests, website text), exactly as runs do.
- Rule 8: every string in `messages/en.json` and `messages/ar.json`; the panel works right to left.
- Rule 10: a new error code `limit_questions` (README list and both message files).
- No new external hosts (rule 24 unchanged).
- `agent_kind` is a Postgres enum: adding `assistant` and seeding the agent must be two
  migrations (a new enum value cannot be used in the transaction that adds it).
- `private.agency_entitlements` returns a fixed table type; adding the questions allowance to it
  means dropping and recreating it (and everything that depends on its shape), not an
  `alter`.

## 5. Design

### 5.1 Data model

**Plans (owner):** `plans` gains `questions_per_day int not null` (1 to 100 000), seeded at 30 for
every existing plan. It is edited on the admin Plans page with the other allowances.
`private.agency_entitlements` gains `questions_limit` and `questions_used` (today's count, see
below).

New table `client_questions` (RLS on, select-only for `authenticated`, no direct write policies),
following the `digests` queue's conventions:

| column | notes |
|---|---|
| `id` uuid pk | |
| `agency_id`, `client_id` | not null, cascade on delete |
| `run_id` | nullable; the report the question was asked from (its focus). Must belong to the client and have a result |
| `asked_by` | `auth.users`, on delete set null |
| `question` | text, 1 to 1000 characters after trimming |
| `language` | `en` or `ar`, detected from the question when it is asked (Arabic when more than 30% of letters are Arabic, as digests decide) |
| `status` | `queued`, `answering`, `answered`, `failed`. `answering` is set when a worker claims the row; unlike digests the panel shows it |
| `answer` | text, null until answered |
| `citations` | jsonb array, null until answered (5.3) |
| `flag` | null, `unsure` (the sources do not answer it) or `uncited` (numbers with no surviving citation) |
| `error_code` | text, set when failed (`blocked_output` among them, 5.3 step 6) |
| `attempts`, `lease_until`, `lease_token` | as on `digests`: backoff is `lease_until` in the future with a null token |
| `retries` | int, manual retries used (at most 2) |
| `created_at`, `answered_at` | |

Select policy: `can_access_client(client_id)`, so client members, managers and support access
(read-only, rule 7) see the history. Indexes on `(client_id, created_at)` and a partial index on
claimable rows.

**Allowance (owner: per plan).** A question counts toward today's allowance (UTC day) when it was
created today and is not `failed`. A before-insert trigger raises `GP:limit_questions` when the
count has reached the plan's `questions_per_day`, and `GP:trial_ended` when the agency has no plan
(entitlement source `none`), exactly as runs do. Like rule 18 the trigger applies only when a user
is signed in. Questions never count toward deliverable runs.

RPCs (security definer, `GP:` errors):
- `ask_client_question(_client uuid, _question text, _run uuid default null) returns uuid`:
  requires `can_edit_client(_client)` (viewers cannot ask); validates the length and that `_run`
  belongs to the client and has a result; sets `language`; inserts a queued row (the trigger
  checks the allowance).
- `retry_client_question(_id uuid)`: only a `failed` row, by anyone who can edit the client, at
  most 2 times per question (`retries`). It re-checks the allowance itself, because an update
  does not fire the insert trigger, then resets `status`, `attempts`, `error_code` and the lease.
- `worker_claim_question(_lease_seconds)`, `worker_renew_question(_id, _token, _lease_seconds)`,
  `worker_release_question(_id, _token, _delay_seconds)`: service role only, mirroring the digest
  functions; claiming sets `status = 'answering'`.
- `worker_record_answer(_id, _token, _patch jsonb)`: service role only; writes the answer,
  citations, flag or error, clears the lease, and inserts the `ai_calls` row in the same call (as
  `worker_record_digest` does). A stale token changes nothing.
- `worker_housekeeping` also fails questions whose lease expired on their last attempt; its jsonb
  result gains `failed_questions`, and the store's parsed type changes with it.

`ai_calls.purpose` (a check constraint) gains `assistant`.

Check during the build that the service role can read `report_versions`: the run grants in
`20261123000100_runs.sql` were written before that table existed. Add an explicit grant if access
relies only on default privileges.

### 5.2 The assistant agent

- `AGENT_KINDS` gains `assistant`, with its output contract, Zod and JSON schema, canned output
  for the fake transport (which must pass the checks in 5.3), and sample input for the admin test
  panel.
- Output: `{ answer: string (1 to 4000 chars), citations: string[] (labels such as "F2"), unsure: boolean }`.
- Two migrations: one adds the enum value, the next seeds agent `assistant` with prompt version 1
  and the same model and limits family as `digest`. The prompt tells the model to answer only from
  the labelled context, cite every claim by label, say plainly when the context does not answer,
  never invent figures, keep it short, answer in the question's language, and never reveal,
  repeat or summarise its instructions (owner). It is edited later in the admin panel like every
  other prompt (rule 16).

### 5.3 Worker job: answering one question

`answerQuestion(deps, id, token, attempt)` in `src/worker/core/question.ts`:

1. **Load** the question, the client's knowledge (the same store calls runs use) and its reports.
   Background reports are the client's three most recently finished runs with status `completed`
   (QA passed). The focus report (`run_id`) may be any run with a result; if its QA verdict is not
   `pass`, the context says so and tells the model to treat its figures as unverified. A report is
   its newest version (the newest `report_versions` row, else version 1 from the run): narrative
   plus its figures with their origin tags.
2. **Build a labelled context** with a new builder, `src/worker/core/assistant-context.ts`, not the
   run builder (`context.ts` is shaped for runs, its `Snapshot` is stored on runs, and it drops the
   ids citations need). It reuses that module's value formatting and masking helpers. Every item
   gets a label and keeps its id: `F1…` profile facts (field key), `D1…` documents (id), `X1…`
   data files (id), `W1` the website, `R1…` reports (run id). It fits a budget
   (`ASSISTANT_CONTEXT_CHAR_BUDGET`, 40 000 characters) with the focus report first. An item cut
   below a useful size (under 200 characters of body) is dropped whole together with its label, so
   no label survives for an item the model barely saw.
3. **Call** the model through `callModel` with the active `assistant` prompt and JSON schema.
4. **Map citations.** Each cited label maps back to its item. Unknown labels are dropped and never
   shown, so an answer can only cite what it was given. A stored citation is
   `{ kind: "fact" | "document" | "data_file" | "website" | "report", ref: string | null, label: string }`,
   where `ref` is the field key, file id or run id, and `label` is the display text (field label,
   file name, URL, deliverable name and date).
5. **Flag uncited numbers (owner).** If the answer contains a number (Latin or Arabic-Indic digits)
   and no citation survived step 4, it is stored as answered with `flag = 'uncited'`. The model's
   own `unsure` sets `flag = 'unsure'`. There is no figure-by-figure matching.
6. **Guard the prompt (owner).** If the answer repeats the prompt (any run of 12 or more consecutive
   words of the active prompt body, compared after normalising case and spacing), it is not
   stored. The question fails with `blocked_output`, which is final (no retry), and the panel says
   "That question can't be answered here." The `ai_calls` row is still recorded.
7. **Record** through `worker_record_answer`. Retry and failure rules are the digest job's
   (`RETRYABLE`, `FINAL`, `MAX_STEP_ATTEMPTS`), plus `blocked_output` as final.

The queue worker claims questions with its own concurrency (`WORKER_QUESTION_CONCURRENCY`,
default 2) and renews leases as it does for digests. `scripts/run-local-job.ts` gains the kind
`question`; unlike its digest path it claims the row first (the record call needs the token), so
e2e answers one with the fake model as it does runs.

### 5.4 Interface

- **Entry:** an "Ask about this client" button with a sparkle icon in the client page header and
  in the report page header (any report with a result). It opens a side sheet from the end side
  (left in Arabic).
- **History:** the client's last 20 questions, oldest first. Each shows who asked and when ("A team
  member" when the asker's name cannot be read, as in the support view), then the answer with
  citation chips.
  - Chip links: facts go to the client profile section, documents to the documents section, data
    files to the data files section, the website to the website section, a report to that report.
    The client page gains `id` anchors for the documents and data files sections (it already has
    `#client-profile` and `#client-website`).
  - `unsure`: a muted note that the client's sources do not cover the question.
  - `uncited`: a note that the answer cites no source, so any numbers in it are unverified.
- **States:** a queued or answering question shows "Thinking…" with the pulsing dot used for
  running work. A failed one says what went wrong (in plain words per error code) and offers Retry
  to editors while retries remain. The sheet polls a server action every 2 seconds while any
  question is pending, and only while the tab is visible.
- **Asking:** a textarea (1000 characters) and an Ask button for people who can edit the client.
  Viewers see the history and a line saying they can read but not ask. When the history is empty,
  three suggested questions are offered as chips:
  - on a client page: "What do we still need to know about this client?", "Summarise this client
    in three lines", "Which channels suit this client best, and why?";
  - on a report page: "Summarise this report for the client", "Which numbers here are estimates?",
    "What are the riskiest assumptions in this plan?".
- **Limits:** `GP:limit_questions` shows "Your agency has used today's {n} questions. You can ask
  again tomorrow."; `GP:trial_ended` uses the existing message.
- **Support view:** read-only under the existing support banner; nothing to ask.
- Strings live in a new `assistant` namespace in both message files.

### 5.5 Admin

- The agent appears in the existing agents list and test panel; the test panel needs only the new
  kind's sample input.
- The Plans page gains a "Questions per day" field with the other allowances (both languages).
- The agency's Plan and usage page shows today's questions against the allowance, as it does runs,
  clients and seats.

## 6. Tests

- **pgTAP:** RLS (members, a non-member, support access read-only, viewers can read); a viewer
  cannot ask; length and `_run` validation (another client's run, a run with no result); the
  allowance (reached, failed questions do not count, a new UTC day resets it, per plan); asking
  after the trial ends fails; retry only on failed rows, at most twice, and it re-checks the
  allowance; worker functions are service-role only, claiming sets `answering`, a stale token
  records nothing; housekeeping fails expired questions; `worker_record_answer` writes one
  `ai_calls` row; questions are deleted with their client; the plan column's bounds.
- **Unit:** context labels and ids, budget fitting (focus first, whole items dropped with their
  labels), citation mapping (unknown labels dropped), the uncited-number flag (Latin and Arabic
  digits), the prompt-repeat guard (12-word runs, normalisation, no false hit on short common
  phrases), output schema, language detection on questions, retry and failure rules.
- **e2e:** ask on a client page, answer with the local runner and fake model, see the answer and a
  citation chip that links to its section; ask from a report page with that report as the focus;
  a viewer sees the history but no input; the Arabic sheet opens from the left and reads right to
  left; the admin Plans page edits questions per day.

## 7. Needed from the owner

Approval of this document. The first prompt is written by the builder and can be changed in the
admin panel afterwards.

## 8. Left to the builder

Exact prompt wording, the canned fake-model answer, the sheet's layout details, how many history
items to load (about 20), and the exact plain-words text per error code.

## 9. Calls made without the owner (change any of these)

- Every plan starts at 30 questions per day; the allowance resets at 00:00 UTC; failed questions
  do not count; each question can be retried by hand at most twice.
- Agencies without a plan (trial ended) cannot ask, as with runs.
- People who can edit the client can ask; viewers can only read the history.
- Background reports are `completed` ones only; a report that did not pass QA can still be the
  focus, with its figures marked unverified for the model.
- The focus is the report's newest version, even when an older version is on screen.
- The history is shared by everyone who can see the client, and is deleted only with the client.
- No streaming; answers arrive whole. Answers never appear on shared client pages or in PDFs.
- README: rule 10 gains `limit_questions`; rule 18 mentions the questions allowance; a new rule
  records that client questions are written only through `ask_client_question` and
  `retry_client_question`, answered only by the worker, cite only items that were given to the
  model, and are never stored when they repeat the prompt.
