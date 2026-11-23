# Milestone 3: Agent Engine, Design

Status: approved by the owner on 2026-11-22, with the review changes in section 10. Parent spec: `2026-11-16-growpin-saas-design.md` (sections 7.4, 7.5, 7.9, 7.10, 8; milestone 3). README architecture rules apply, with the one amendment in 5.2.

## 1. Intent

Clients now hold real knowledge (M2). M3 lets an agency strategist pick a client and a deliverable, press Run, close the tab, and have a team of AI agents do the work on the server, with every step, cost and QA result recorded. The platform owner writes and tunes the agents from an **admin panel**, with no code deploy. Agencies run the agents on their own, with no GrowPin staff involved per run.

Owner decisions (this conversation): there are no exported prompts, so **the builder writes the starting prompts for all 12 roles**; the owner edits them afterwards in an admin panel; agencies use the agents autonomously.

## 2. Goals, non-goals, anti-goals

**Goals**
- OpenRouter module: the only code that calls a model; typed errors; tokens and real cost captured per call.
- Agent registry with versioned prompts, model, max tokens, temperature and active flag, editable in an admin panel, with rollback.
- 12 starting agents with prompts written by the builder, English and Arabic output.
- The run workflow from spec 7.4: intake snapshot, Director plan, optional clarification pause, parallel specialists, consolidation, QA, one automatic revision, statuses, 3-attempt retries, idempotent steps.
- Digests of documents and data files (deferred from M2), each fact with its source reference.
- Run history page, in-app and email notification, cost tracking (per call, step, run, client, agency, month) with a per-run ceiling.
- Plans, entitlement checks (runs per month, active clients, seats), run counting rules from 7.9, and manual plan grants by the platform admin.

**Non-goals (later milestones)**
- Report page, charts, editing, versions (M4). In M3 a run's result is shown as plain narrative plus a validated, unrendered data block.
- Sharing, white-label, PDF (M5). Billing and checkout (M6). Support access UI, evaluation set, penetration test (M7).

**Anti-goals**
- An agent claiming to have read something it did not, or a `client_data` number not found in the client's knowledge.
- A run Completed while a required step failed, was skipped without reason, or QA blocked it. An honest refusal is never a Pass.
- A step run twice in parallel or re-billed after success.
- Model cost nobody can see, or a run that spends past its ceiling.
- Prompts or keys reaching an agency user's browser. A platform admin reading agencies' client data.
- Another agency, or a viewer, starting or reading runs they should not.

## 3. Approaches considered

How runs execute:
- **A. Trigger.dev tasks (spec choice, kept).** Durable, retries, per-agency concurrency queues, survives closed tabs. Costs a new account, a deployed worker and a secret outside Vercel.
- **B. Vercel functions with a database queue.** One fewer vendor, but runs of many minutes fight function time limits (the client page already needs `maxDuration`) and we would rebuild retries and queues.
- **C. Inline in the request.** Rejected: a closed tab would kill the run.

**Chosen: A**, as the owner's spec decided. Fallback if the Trigger.dev account is not ready: slice 3a does not need it.

How the worker writes to the database (the real design question):
- **Service-role key inside the worker only.** Simplest and standard for jobs. Needs rule 6 amended.
- **Per-run signed token with RPC-only access.** Keeps rule 6 literally, but every worker write becomes a custom auth path, which is more code and more ways to get it wrong.

**Chosen: service-role key, confined.** See 5.2.

Slicing: **3a** foundation (OpenRouter module, registry, admin panel, prompts, admin test runs), **3b** worker, digests and run workflow, **3c** history, notifications, entitlements and plan grants. Each slice ends tested, merged and live, with its own plan. This design covers all three; plans are written one at a time.

## 4. Constraints

- OpenRouter is the only AI provider; keys are server-side only (BR-04). Calls use the provider setting that excludes providers that train on or retain prompts, where available.
- Personal data is masked before anything reaches a model (rule 13): models only ever see profile facts, document text, masked summaries and website text.
- Every run is reproducible: the intake snapshot of profile, digests and brief is stored with the run.
- `en` and `ar` parity, logical CSS, RLS on every table, no direct writes on RPC-managed tables, `GP:` errors (README rules 1 to 14).
- Platform admins see metadata only (counts, statuses, costs, error codes), never client profiles, documents, step outputs or reports (rule 7).

## 5. Design

### 5.1 Data model (new tables, all RLS, select-only for authenticated)

- `agents` (key, name, role description, model, max_tokens, temperature, active, active_prompt_version) and `prompt_versions` (agent, version, body, created_by, created_at, note). A version is never edited, only added; activating or rolling back moves the pointer. Prompts are readable only by platform admins; agency users never get a select policy.
- `deliverable_types` (key, name, core_agents[], expected_parts[], layout_key, active), seeded with the four types plus custom (spec 7.4 table).
- `plans` (key, name, runs_per_month, active_clients, seats, concurrent_runs, prices left null until M6), `agency_plan_grants` (agency, plan, granted_by, reason, ends_at), `usage_counters` (agency, month, runs_started, runs_refunded).
- `runs` (agency, client, type, language, brief, context_snapshot jsonb, plan jsonb, status, attempt counters, cost_micro_usd, ceiling, created_by, timings) and `run_steps` (run, agent, prompt_version, model, status, attempt, input_ref, narrative, data jsonb, error_code, tokens_in, tokens_out, cost, timings), `qa_reviews`.
- `ai_calls` (agency, client, run, step, model, tokens_in, tokens_out, cost from OpenRouter's response, latency, error_code). One row per call, including failures and digest calls; all roll-ups read from it.
- `digests` (agency, client, source kind and id, facts jsonb each with source reference, model, status).
- `notifications` (user, kind, run, read_at).
- Statuses are exactly those of spec 7.4; a database constraint forbids Completed while any required step is not completed.

### 5.2 Worker, and the one rule amendment

Trigger.dev tasks call Postgres through the service-role key. **Rule 6 is amended:** the service-role key may exist only in the Trigger.dev environment and only code under `src/worker/` may use it; it is never set on Vercel, never imported by `src/app` or `src/lib` code that runs in the web app, and a unit test fails the build if it is. The worker re-checks everything it is handed (agency, client, entitlement) from the database rather than trusting the payload. Browser-started actions (start run, cancel, answer clarification) are normal RPCs under the user's session, which enqueue the job.

### 5.3 OpenRouter module (`src/lib/ai/`)

One function `callModel({ agent config, system, messages, schema? })` returning text, parsed data, usage and real cost. Typed errors: not_configured, rate_limited, credits, refused, upstream, network, timeout, invalid_output. Every call writes an `ai_calls` row. Structured output is validated with Zod; invalid or truncated JSON yields a retryable `incomplete`, never a silent accept. Fault injection is built in for tests (a fake transport), so no test spends money.

### 5.4 Agents and prompts

The 12 roles: Marketing Director, Strategy, Paid Media, CRM & Automation, Commercial Consultant, SEO, Content & Social, B2B Sales, Analytics, CRO, Creative, QA Reviewer. The builder writes each prompt in English with an explicit marketing-grade Modern Standard Arabic output rule (proper nouns and platform names kept as-is) and the shared structured-output contract of spec 7.5. Every prompt carries the evidence rules: cite only what is in the provided context, label every number's origin, say "unknown" instead of inventing, never imply reading a source that was not provided. The prototype lessons are encoded: consolidation never reproduces specialist sections, QA returns Blocked rather than passing an impossible brief, and the Director must include requested specialists (FR-22). Seeded by a migration as version 1; the default model per agent is a builder's call, set to a mid-priced OpenRouter model and changeable in the panel.

### 5.5 Admin panel (`/[locale]/admin`, platform admins only)

Gated by `is_platform_admin()` in the route and by RLS. Sections: **Agents** (list, edit model, tokens, temperature, active; prompt editor with save-as-new-version, version history, activate, roll back, and a "test with sample input" action that calls the model and shows the output without touching any client data); **Deliverable types** (core agents, expected parts); **Plans and grants** (edit allowances, grant a plan to an agency with a reason and optional end date, audit-logged); **Monitoring** (runs by status, retry and failure rates, QA verdict mix, cost per run, agency and model, metadata only). Full English and Arabic. Platform admins are created by a manual insert as in M1; no self-service path.

### 5.6 Run workflow (slice 3b)

One Trigger.dev task per run, each step a child task with idempotency key `run:step:attempt`. Order: entitlement check and counter increment (at start), intake snapshot, Director plan (JSON, validated: unknown agents rejected, dependencies ordered, cycles rejected, core and explicitly requested agents present or each omission explained), clarification pause if the Director needs answers, specialists in parallel where independent, consolidation (narrative plus merged data only), QA on the actual final text and numbers (including a check that `client_data` numbers exist in the snapshot), one automatic revision on Needs Revision, then final status. Max 3 attempts per step with backoff inside the budget; successful outputs survive failures; "retry failed step" differs from "re-run". The run stops safely when its cost ceiling is exceeded. Each agency has a concurrency limit from its plan; extras stay Queued.

### 5.7 Digests (slice 3b, in the worker)

After a document or data file parses, a digest job asks a model for key facts with source references (page, sheet or column) and stores them in `digests`. Digest input is the already-masked text or summary, never the raw file. Failure leaves the file usable and marks the digest failed with a visible retry.

### 5.8 Run counting and entitlements (slice 3c)

As spec 7.9: a run counts when it starts; refunded automatically if it ends Failed or Cancelled before any specialist completes; retries, the one automatic revision, resuming after a clarification and one user-requested revision are free; Blocked counts. Entitlements (runs, clients, seats) are enforced in RPCs before the action, with a clear upgrade message. Without a grant, a new agency gets a small trial allowance (builder's call: 3 runs, 14 days, whichever first).

### 5.9 Interface

Client page: a **Run** action (type, language, brief) and the client's run list. A **Runs** page per agency with status, cost and filters, and a run detail view showing plan, each step's status, attempts, output, tokens and cost, and QA findings. Waiting-for-input shows the Director's questions with an answer form. A bell and an email on finish or when input is needed. Viewers see run history read-only and cannot start, answer or cancel.

## 6. Tests

- **pgTAP:** isolation for every new table (agency A vs B, unassigned strategist, viewer cannot start/cancel/answer); prompts unreadable by agency users; non-admins cannot edit agents or grant plans; the Completed-requires-all-steps constraint; counter and refund rules; entitlement refusal at limits.
- **Unit:** OpenRouter module with a fake transport (every typed error, truncated JSON, cost capture); plan validation (unknown agent, cycle, missing core agent); workflow state machine and retry cap and idempotency; cost ceiling; digest masking guarantee; a test that fails if the service-role key is referenced outside `src/worker/`; message key parity.
- **Fault injection:** rate limit, timeout, truncated and invalid JSON at each stage.
- **e2e:** admin edits a prompt and rolls back; a strategist starts a run against the fake model and sees it finish; a viewer sees it read-only; a limit shows the upgrade message; Arabic and English.
- **Live checks per slice** on the deployed site with a real OpenRouter key (small, cost-capped): one digest in 3a, one full run in 3b.

## 7. Needed from the owner

- 3a: an OpenRouter account and API key (set as an environment variable on Vercel; a spending cap on the key is advised).
- 3b: a Trigger.dev project; its secret keys and the Supabase service-role key go into the Trigger.dev environment only, never Vercel.
- 3c: Resend domain verification if invitation and run emails are to send from the real domain.
- Arabic output quality of every deliverable is signed off by the owner before launch (spec section 10).

## 8. Left to the builder

Default model per agent, prompt wording and length, digest fact schema, ceiling default per run, trial allowance, admin panel layout, table and RPC SQL, notification copy (Arabic copy reviewed by the owner before launch).

## 9. Calls made without the owner (change if wrong)

- Service-role key confined to the worker, rule 6 amended (5.2). This is the one security-relevant call: please confirm it.
- Three slices, each shipped and live before the next (3a, 3b, 3c).
- No report rendering in M3; runs show plain narrative and a validated data block.
- Prompts are hidden from agencies and editable only by platform admins, versioned with rollback.
- Trial: 3 runs or 14 days. Per-run cost ceiling on by default.

## 11. Slice status

3a (agents and admin panel), 3b (runs and digests) and 3c (plans, limits, notifications, run history; see `2026-11-23-m3c-plans-notifications-design.md`) are built. In 3b the background jobs moved from Trigger.dev to the database queue and worker on the VPS (`2026-11-23-vps-deploy-design.md`).

## 10. Review changes (2026-11-22, before the 3a plan)

1. **Digests move from 3a to 3b.** A digest needs the digest agent's prompt, and prompts are readable only by platform admins, so code running under an agency user's session cannot load it without exposing prompts to that user's browser key. The spec also puts digests on the job system (section 8). In 3b the worker (service-role key) runs them. 3a therefore ships no agency-facing AI feature; its live check is an admin test run.
2. **Registry entries vs roles.** The 12 roles become 14 registry entries: the Marketing Director has two (`director_plan` and `director_consolidate`, since planning and consolidation need different instructions and output shapes), plus one utility entry, `digest`. Each entry has a `kind`: `planner`, `specialist` (10 entries), `consolidator`, `qa`, `digest`. Entries of the four non-specialist kinds cannot be deactivated.
3. **Output contract is appended by code.** The editable prompt holds the role's instructions. The JSON output contract for its kind and the output-language rule are fixed text appended by code, so editing a prompt can never break the parser. Output is always validated with Zod.
4. **`ai_calls.purpose`** is one of `admin_test`, `digest`, `run_step`. In 3a only platform admins write rows (admin test runs, through an admin-only RPC); agency and client are null for those.
5. **Fake model for tests.** `AI_FAKE_TRANSPORT=1` makes the AI module return canned valid output with no network call. It is e2e-only, server-only and ignored when `VERCEL` is set, like `WEBSITE_FETCH_ALLOW_HOSTS`.
