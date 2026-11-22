# Milestone 3b: Worker, Digests and Run Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A strategist starts a deliverable run for a client and can close the tab. A background worker builds a context snapshot, gets a validated plan from the Director, pauses for clarification when needed, runs the specialists in parallel, consolidates, runs QA (with one automatic revision), and ends the run in an honest status. Every step, attempt, token and cost is recorded. Documents and data files also get AI digests.

**Architecture:** The workflow is a resumable state machine, `advanceRun(runId, deps)`, in `src/worker/core/`. It holds no secrets and is unit-tested against an in-memory store and a scripted model. Two thin hosts drive it:
- **Trigger.dev tasks** (`src/worker/tasks/`, production). Specialists run as child tasks through `batchTriggerAndWait`. Clarification waits on a waitpoint token.
- **A local runner script** (`scripts/run-local-job.ts`, used for e2e and local development). It runs steps in-process and exits when the run waits for input.

The worker reads and writes Postgres with the service-role key. That key exists only in the Trigger.dev environment and in local scripts, and only `src/worker/` and `scripts/` may reference it (README rule 6, amended). Browser actions (start, cancel, answer, request a digest) are normal user-session RPCs, and a server-only dispatcher hands the job to Trigger.dev.

**Tech Stack:**
- The existing stack.
- `@trigger.dev/sdk` 4.x, as a dependency: tasks, `tasks.trigger`, `batchTriggerAndWait`, `wait.createToken`, `wait.forToken`, `wait.completeToken`, `runs.cancel`.
- `trigger.dev` CLI, through npx: `dev` and `deploy`.
- `tsx`, as a dev dependency, for the local runner.

**Spec:** `docs/superpowers/specs/2026-11-22-m3-agent-engine-design.md`. Its sections 5.1, 5.2, 5.6, 5.7 and 10 apply, and section 10 overrides earlier text. The parent spec is `2026-11-16-growpin-saas-design.md` (§7.4 workflow, statuses and failure handling; §7.5 structured output).

## Global Constraints

- **README rules 1 to 16 hold, except rule 6, which this plan amends to:** "No service-role key in web app code. `SUPABASE_SERVICE_ROLE_KEY` may be read only in `src/worker/env.ts` and `scripts/`. It is set only in the Trigger.dev environment (and locally for scripts), never on Vercel. Code in `src/app`, `src/components` and `src/lib` may import from `src/worker` only with `import type`." A unit test enforces this.
- **Run statuses are exactly** `queued`, `running`, `waiting_for_input`, `needs_revision`, `blocked`, `failed`, `cancelled`, `completed`. `draft` is in the enum but is not used in 3b.
- **Step statuses are exactly** `queued`, `running`, `completed`, `failed`, `incomplete`, `skipped`, `blocked`, `cancelled`.
- **The database forbids `completed`** while any step of the run is not `completed` or `skipped` with a reason.
- **At most 3 attempts per step**, enforced in the database by a check on `attempt <= 3` plus the claim RPC.
  - A completed step is never run or billed again.
  - Two executions of one step never overlap.
  - Successful outputs survive a failed run.
- **Errors fall into two groups.**
  - Retryable: `rate_limited`, `upstream`, `network`, `timeout`, `truncated`, `invalid_output`, `invalid_plan`. Each failed attempt counts against the 3.
  - Final, fail at once: `not_configured`, `credits`, `refused`, `bad_request`, `cost_ceiling`.
- **Cost ceiling per run:** `DEFAULT_RUN_COST_CEILING_USD = 2` (a constant in `src/worker/core/limits.ts`, stored on the run at start). The check runs before every model call, against the sum of `ai_calls.cost_usd` for the run. When it is reached, the run fails with `cost_ceiling`.
- **One automatic revision at most.** On `needs_revision`, re-run consolidation once with the QA findings, then QA again. The second verdict is final.
- **Clarification waits at most 7 days.** On timeout the run becomes `cancelled` with error `no_answer`.
- **Deliverable types seeded:**
  - `lead_gen_90`: core `strategy`, `paid_media`, `crm_automation`, `commercial`.
  - `go_to_market`: `strategy`, `commercial`.
  - `paid_ads`: `paid_media`, `creative`.
  - `content_calendar`: `content_social`, `creative`.
  - `custom`: none.
- **Models only ever see** profile facts, digests, document text, the stored masked data-file `summary` and `parsed_preview`, and website snapshot text. Never raw files. README rule 13 holds.
- **Who may do what:** strategists, admins and owners with `can_edit_client` may start, cancel and answer runs, and request digests. Anyone with `can_access_client` reads runs, steps and digests. Viewers never write. Prompts are never copied into any table agencies can read (rule 16).
- **Per-agency concurrency:** a fixed `perKey: 2` concurrent runs per agency. Plan-based limits arrive in 3c.
- **Every string goes through next-intl** with en and ar parity, and layouts use only logical CSS. New `GP:` codes: none (reuse `not_allowed`, `invalid_input`, `not_found`).
- **Before each commit:** `npm run check` and `npx supabase test db` must pass. UI tasks also need `npm run e2e`, run with local `NEXT_PUBLIC_SUPABASE_*` overrides, because `.env.local` points at the hosted project.

## Review Focus

1. **The worker dies after the model answered but before the result was saved, and Trigger.dev retries the step.** The retry must not lose the output silently or skip billing. Saving the output and the `ai_calls` row is one RPC (one transaction). A retry of a step already `completed` returns the stored output and calls no model. Tests: Task 5, `executeStep returns the stored output for a completed step without calling the model`; Task 1 pgTAP, `finish_step writes the step and its ai_call atomically`.
2. **The same run is triggered twice (a double click, or a retried dispatch).** Steps must not run twice in parallel. The dispatch idempotency key is the run id, and `claim_step` succeeds only from a claimable state. Tests: Task 1 pgTAP, a second claim of a `running` step is refused; Task 5, a refused claim makes no model call.
3. **The Director's plan names an unknown agent, has a dependency cycle, or drops a core or explicitly requested agent without explaining it.** The plan step is `incomplete` and retried. After 3 attempts the run is `failed` with `invalid_plan`, and no specialist runs. Test: Task 4 and Task 6.
4. **Someone other than an assigned editor acts on a run:** a viewer, an unassigned strategist, or another agency's owner tries to start, cancel or answer it, or to read its steps. Every action is refused and nothing is visible. Answering twice, or after a cancel, is refused, so the waitpoint token is completed at most once. Test: Task 1 pgTAP.
5. **The cost ceiling is crossed while three specialists run in parallel.** Each call checks before it starts. A step refused for `cost_ceiling` fails without a model call, and the run ends `failed` with `cost_ceiling`. It may overshoot by the calls already in flight, which is documented. Test: Task 5 and Task 6.

---

## File Structure

```
supabase/migrations/20261123000100_runs.sql            enums, deliverable_types (+seed), runs, run_steps, digests,
                                                       private.run_waits, user RPCs, worker RPCs, grants, completion guard
supabase/tests/060-runs.test.sql
src/worker/
  env.ts                 readWorkerEnv (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY); the only reader of the key
  core/limits.ts         MAX_STEP_ATTEMPTS, DEFAULT_RUN_COST_CEILING_USD, CONTEXT_CHAR_BUDGET, CLARIFICATION_TIMEOUT
  core/types.ts          RunRow, StepRow, RunStore interface, StepRunner interface, Deps
  core/context.ts        buildSnapshot, renderContext
  core/plan.ts           validatePlan, layers
  core/step.ts           executeStep
  core/run.ts            advanceRun
  core/digest.ts         digestSource, detectLanguage
  store/supabase-store.ts  RunStore over supabase-js with the service key
  tasks/run-deliverable.ts  run-step.ts  digest-file.ts     Trigger.dev tasks (thin)
src/lib/jobs/dispatch.ts  dispatchRun, dispatchDigest, completeWait, cancelJob (server-only; type-only imports of tasks)
src/lib/runs/             queries.ts, actions.ts (start, cancel, answer), validate.ts
src/components/runs/      start-run-dialog.tsx, run-detail.tsx, step-list.tsx, clarification-form.tsx, run-status-badge.tsx
src/app/[locale]/app/[agencyId]/runs/[runId]/page.tsx
src/app/[locale]/admin/deliverables/page.tsx, src/components/admin/deliverable-types-form.tsx
scripts/run-local-job.ts  trigger.config.ts
tests/unit/worker-*.test.ts, tests/unit/jobs-dispatch.test.ts, tests/unit/service-key-boundary.test.ts
e2e/runs.spec.ts
```

---

### Task 1: Run, step and digest tables, RPCs and grants

**Files:**
- Create: `supabase/migrations/20261123000100_runs.sql`, `supabase/tests/060-runs.test.sql`
- Modify: `supabase/tests/010-schema.test.sql` (table count), `src/lib/supabase/database.types.ts` (regenerate)

**Interfaces:**
- Consumes:
  - `can_access_client`, `can_edit_client`, `private.log_audit`.
  - `agents` and `ai_calls` (3a).
  - `client_documents.text_content`, and `client_data_files.summary` and `parsed_preview` (M2).
- Produces:
  - **Enums:**
    - `run_status`: the eight statuses above plus `draft`.
    - `step_status`: the eight step statuses.
    - `qa_verdict`: `pass`, `needs_revision`, `blocked`.
  - **`deliverable_types`:**
    - Columns: `key` pk (`^[a-z][a-z0-9_]{0,39}$`), `name_en`, `name_ar`, `core_agents text[] not null default '{}'`, `expected_parts text[] not null default '{}'`, `layout_key text not null`, `active bool default true`, `sort_order int`.
    - Seeded with the 5 types from Global Constraints. `expected_parts`: `{metrics,charts,roadmap}`, with `{metrics,charts,calendar}` for the content calendar.
    - Select: everyone who is authenticated (no secrets).
    - Write: only through `admin_update_deliverable_type(_key, _core_agents text[], _active bool)`. Platform admins only. Unknown agent keys give `GP:invalid_input`. Audited as `deliverable_type.updated`.
  - **`runs`:**
    - Columns:
      - Identity and setup: `id uuid pk`, `agency_id`, `client_id`, `type_key` (references `deliverable_types`), `language text check in ('en','ar')`, `brief text` (≤ 8,000), `requested_agents text[] default '{}'`.
      - State: `status run_status default 'queued'`, `context_snapshot jsonb`, `plan jsonb`, `questions jsonb`, `answers jsonb`, `result jsonb`, `qa_verdict qa_verdict`, `revision_count int default 0 check (revision_count <= 1)`.
      - Cost and error: `cost_ceiling_usd numeric(10,4) not null`, `error_code text`.
      - Who and when: `created_by`, `created_at`, `started_at`, `finished_at`, `updated_at`.
    - Select: `can_access_client(client_id)`.
  - **`run_steps`:**
    - Columns: `id uuid pk`, `run_id` (cascade), `agency_id`, `client_id`, `step_key text` (`plan`, `spec:<agent>`, `consolidate`, `qa`, `consolidate_r1`, `qa_r1`), `agent_key`, `prompt_version int`, `model text`, `status step_status default 'queued'`, `attempt int default 0 check (attempt between 0 and 3)`, `depends_on text[] default '{}'`, `task text`, `narrative text`, `data jsonb`, `error_code text`, `skip_reason text`, `tokens_in int default 0`, `tokens_out int default 0`, `cost_usd numeric(12,6) default 0`, `started_at`, `finished_at`.
    - `unique (run_id, step_key)`, and `check (status <> 'skipped' or skip_reason is not null)`.
    - Select: `can_access_client(client_id)`.
  - **`ai_calls.run_id`:** add `run_id uuid references runs on delete set null` and `step_id uuid`.
  - **`digests`:**
    - Columns: `id`, `agency_id`, `client_id`, `document_id uuid` (references `client_documents`, cascade), `data_file_id uuid` (references `client_data_files`, cascade), `status text check in ('pending','ok','failed')`, `facts jsonb`, `language text`, `model text`, `error_code text`, `updated_at`.
    - Checks: exactly one of `document_id` and `data_file_id` is set; unique on each.
    - Select: `can_access_client`.
  - **`private.run_waits (run_id pk references runs on delete cascade, token_id text not null, created_at)`:** readable by no API role.
  - **Completion guard:** a trigger on `runs` raises `GP:invalid_input` when the status changes to `completed` while any step of the run is not `completed` or (`skipped` with `skip_reason`), or while `qa_verdict` is not `pass`.
  - **User RPCs** (authenticated; `GP:not_authenticated`, then `GP:not_allowed` unless `can_edit_client`):
    - `start_run(_client uuid, _type text, _language text, _brief text, _requested text[]) returns uuid`.
      - Validates that the type is active, the language is valid, the brief is at most 8,000 characters, and each requested agent is an active specialist.
      - Inserts the run as `queued`, with the ceiling from a SQL constant equal to `DEFAULT_RUN_COST_CEILING_USD`.
      - Audits `run.started`.
    - `cancel_run(_run uuid) returns void`.
      - Allowed only from `queued`, `running` or `waiting_for_input`; otherwise `GP:invalid_input`.
      - Sets the run to `cancelled`, and every step in `queued` or `running` to `cancelled`.
      - Audits `run.cancelled`.
    - `answer_run(_run uuid, _answers jsonb) returns text`.
      - Allowed only while `waiting_for_input`, with `_answers` a JSON array of strings, one per question, each at most 2,000 characters.
      - Stores the answers, sets the status to `running`, deletes the `private.run_waits` row and returns its `token_id`.
      - A second call fails with `GP:invalid_input`, because the status is no longer `waiting_for_input`.
      - Audits `run.answered`.
    - `request_digest(_kind text, _id uuid) returns uuid`.
      - The file must be `parsed`; otherwise `GP:invalid_input`.
      - Upserts a `pending` digest row and returns its id.
  - **Worker RPCs** (`security definer`; execute granted to `service_role` only, revoked from `public`, `anon` and `authenticated`):
    - `worker_claim_step(_run uuid, _step_key text, _agent text, _depends text[], _task text) returns table(step_id uuid, status step_status, attempt int)`.
      - Creates the step if it is missing.
      - When the status is `queued`, `incomplete` or `failed`-retryable (`error_code` in the retryable list) and `attempt < 3`, it sets `running` and `attempt + 1` and returns the row.
      - When the step is `completed`, it returns it unchanged.
      - When it is `running`, or `attempt = 3`, it returns the row unchanged, and the caller treats it as not claimed.
      - Refuses with `GP:invalid_input` when the run is `cancelled` or finished.
    - `worker_finish_step(_step uuid, _status step_status, _narrative text, _data jsonb, _error text, _agent text, _version int, _model text, _tokens_in int, _tokens_out int, _cost numeric, _latency int, _outcome text) returns void`.
      - In one transaction: updates the step (adding tokens and cost) and inserts the `ai_calls` row (purpose `run_step`, with agency, client, run and step).
      - When `_model` is null (no call was made), it inserts no `ai_calls` row.
    - `worker_update_run(_run uuid, _patch jsonb) returns void`. It sets only whitelisted columns: `status`, `context_snapshot`, `plan`, `questions`, `result`, `qa_verdict`, `revision_count`, `error_code`, `started_at`, `finished_at`.
    - `worker_set_wait(_run uuid, _token text) returns void`.
    - `worker_record_digest(_digest uuid, _status text, _facts jsonb, _language text, _model text, _error text, _tokens_in int, _tokens_out int, _cost numeric, _latency int)`. It also writes an `ai_calls` row with purpose `digest`.
  - **Grants to `service_role`:**
    - Select on `clients`, `client_facts`, `client_documents`, `client_data_files`, `website_snapshots`, `agents`, `prompt_versions`, `deliverable_types`, `runs`, `run_steps`, `digests` and `ai_calls`.
    - Execute on the worker RPCs.
    - No direct insert, update or delete on any table.

- [ ] **Step 1: Write the failing test** `060-runs.test.sql`, using the fixture shape of `040-knowledge` (ownerA, stratA1 assigned to client A1, stratA2 unassigned, viewerA assigned, ownerB) plus `tests.authenticate_service()`.
  - Add `tests.authenticate_service()` to `000-helpers.sql`: it sets role `service_role` with claims `{"role":"service_role"}`.
  - Key assertions:

```sql
as stratA1: start_run(A1,'lead_gen_90','en','Brief',{}) lives; status = 'queued'; cost_ceiling_usd = 2
as stratA1: start_run(A1,'nope',...) -> GP:invalid_input; start_run(A1,'lead_gen_90','fr',...) -> GP:invalid_input
as stratA1: start_run(A1,'lead_gen_90','en','B','{qa_reviewer}') -> GP:invalid_input   -- requested must be a specialist
as viewerA / stratA2 / ownerB: start_run -> GP:not_allowed; stratA2 and ownerB see no runs; viewerA sees the run
as stratA1: insert into runs / update runs set status -> 42501
service:   worker_claim_step(run,'plan','director_plan',{}, null) returns attempt 1 status running
service:   second worker_claim_step(run,'plan',...) returns status running attempt 1 (not claimed again)
service:   worker_finish_step(step,'incomplete',..., model 'm/x', 10,5,0.01,...,'invalid_output'); claim again -> attempt 2
service:   after attempt 3 fails, claim returns attempt 3 unchanged
service:   worker_finish_step(...'completed'...) then ai_calls has exactly one row per finish with model set, run_id set
service:   worker_finish_step with a bad status argument raises and leaves NO ai_calls row (atomicity)
service:   worker_update_run(run,'{"status":"completed","qa_verdict":"pass"}') with a non-completed step -> GP:invalid_input
service:   worker_update_run(run,'{"agency_id":"..."}') changes nothing (whitelist)
as stratA1: cancel_run(run) lives; steps queued/running -> cancelled; cancel_run again -> GP:invalid_input
service:   worker_claim_step on a cancelled run -> GP:invalid_input
waiting:   service sets status waiting_for_input + worker_set_wait(run,'waitpoint_x');
           as viewerA answer_run -> GP:not_allowed; as stratA1 answer_run(run,'["a"]') returns 'waitpoint_x';
           second answer_run -> GP:invalid_input; select from private.run_waits as authenticated -> 42501
as stratA1: worker_claim_step(...) -> 42501 (authenticated cannot execute worker RPCs)
deliverable_types: 5 rows; as ownerA admin_update_deliverable_type -> GP:not_allowed
digests:   request_digest('document', parsedDoc) lives; on an unparsed doc -> GP:invalid_input; viewerA -> GP:not_allowed
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL (relation `runs` does not exist).
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: all PASS.
- [ ] **Step 5: Run** `npm run db:types && npm run check`. Expected: PASS.
- [ ] **Step 6: Commit:** `feat(db): runs, steps, digests and worker RPCs`.

---

### Task 2: Worker env, store and the service-key boundary

**Files:**
- Create: `src/worker/env.ts`, `src/worker/core/limits.ts`, `src/worker/core/types.ts`, `src/worker/store/supabase-store.ts`, `tests/unit/service-key-boundary.test.ts`, `tests/unit/worker-fake-store.ts` (a test helper, not a test)
- Modify: `package.json` (add `@trigger.dev/sdk` ^4, dev `tsx`), `.env.example` (comment that `SUPABASE_SERVICE_ROLE_KEY` is for the worker and scripts only, and is never set on Vercel)

**Interfaces:**
- Produces:
  - `readWorkerEnv(source): { supabaseUrl: string; serviceKey: string }`. It throws `MissingEnvError` when either is missing. It reads `SUPABASE_URL`, falling back to `NEXT_PUBLIC_SUPABASE_URL`.
  - `limits.ts`: `MAX_STEP_ATTEMPTS = 3`, `DEFAULT_RUN_COST_CEILING_USD = 2`, `CONTEXT_CHAR_BUDGET = 60_000`, `CLARIFICATION_TIMEOUT = "7d"`, `RETRYABLE` and `FINAL` (the error sets from Global Constraints).
  - `types.ts`:
    - `RunRow` and `StepRow`, typed from the database types.
    - `ClientKnowledge = { facts; documents: { id; fileName; text: string | null; digest: DigestFact[] | null }[]; dataFiles: { id; fileName; kind; periodStart; periodEnd; summary; preview; digest }[]; website: { url; fetchedAt; text } | null }`.
    - `interface RunStore`:
      - `getRun(id)`, `loadKnowledge(clientId)`, `getAgent(key)` returning `{ agent, body, version }` (the active version), `getDeliverableType(key)`.
      - `claimStep(runId, stepKey, agent, dependsOn, task)` returning a `StepRow`.
      - `finishStep(stepId, outcome)`, `updateRun(runId, patch)`, `setWait(runId, tokenId)`.
      - `runCost(runId)` returning a `number`, `listSteps(runId)`.
      - `getDigestSource(digestId)` and `recordDigest(...)`.
    - `interface StepRunner { runSpecialists(specs: StepSpec[]): Promise<StepResult[]> }`, where `StepSpec = { runId; stepKey; agentKey; task; dependsOn; userMessage }`.
    - `Deps = { store: RunStore; callModel: typeof callModel; runner: StepRunner; waitForAnswers(runId): Promise<"answered" | "timeout" | "pending"> }`. `"pending"` means the host will resume later (the local runner).
  - `createSupabaseStore(env): RunStore`: supabase-js with the service key, `persistSession: false`. Writes go only through the `worker_*` RPCs.
  - `createFakeStore(seed)` in the test helper: an in-memory `RunStore` that follows the same claim and finish rules as the SQL. Tasks 5 and 6 rely on it.
- The boundary test, `service-key-boundary.test.ts`:
  - `it("only src/worker/env.ts and scripts/ read SUPABASE_SERVICE_ROLE_KEY")`
  - `it("src/app, src/components and src/lib import src/worker only with import type")`
  - `it("no file under src/worker contains 'use client'")`

- [ ] **Step 1: Write the boundary test and a `readWorkerEnv` test** (missing key throws; the URL falls back to `NEXT_PUBLIC_SUPABASE_URL`).
- [ ] **Step 2: Run** `npx vitest run tests/unit/service-key-boundary.test.ts tests/unit/worker-env.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Install the packages,** then implement the files.
- [ ] **Step 4: Run** the same tests, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): worker env, run store and service-key boundary`.

---

### Task 3: Context snapshot

**Files:**
- Create: `src/worker/core/context.ts`
- Test: `tests/unit/worker-context.test.ts`

**Interfaces:**
- Consumes: `ClientKnowledge`; `FIELDS` and `computeGaps` from `src/lib/knowledge`.
- Produces:
  - `buildSnapshot(k: ClientKnowledge, brief, typeKey, requested): Snapshot`, a JSON-safe object stored on the run.
  - `renderContext(s: Snapshot): string`, the text every agent receives.

  The order is: profile facts as `- <field label en>: <value> [<source label>]`; required gaps listed as `[missing]`; then for each document, its digest facts if the digest is `ok`, otherwise its text; then each data file's masked summary and preview; then the website text with its URL and date; then the brief and the requested agents.

  The total is capped at `CONTEXT_CHAR_BUDGET`, cutting long documents and website text proportionally, with a note `[truncated]`. A source that does not exist produces the line `No <documents|data files|website> were provided.` so an agent cannot imply having read one.

- [ ] **Step 1: Write the failing tests:**
  - `it("renders each fact with its source label and lists missing required fields")`
  - `it("prefers an ok digest over raw document text")`
  - `it("uses only the stored masked summary and preview of data files")`: build a data file whose `summary` lists masked column `Email` with no values. The rendered text must not contain `@`.
  - `it("says plainly when no documents, data files or website were provided")`
  - `it("stays within CONTEXT_CHAR_BUDGET and marks truncation")`: two 50,000-character documents.
  - `it("snapshot is JSON round-trippable")`
- [ ] **Step 2: Run** `npx vitest run tests/unit/worker-context.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same test. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): context snapshot for agents`.

---

### Task 4: Plan validation and step order

**Files:**
- Create: `src/worker/core/plan.ts`
- Test: `tests/unit/worker-plan.test.ts`

**Interfaces:**
- Consumes: the `plannerOutput` type (3a `schemas.ts`).
- Produces:
  - `validatePlan(plan, o: { specialists: string[]; core: string[]; requested: string[] }): { ok: true; steps: PlanStep[] } | { ok: false; reasons: string[] }`. It rejects a plan when:
    - a step's agent is not an active specialist key;
    - an agent appears twice;
    - `depends_on` names an agent that is not in the plan;
    - there is a dependency cycle;
    - a core or requested agent is neither in `steps` nor in `omissions` with a non-empty reason;
    - the plan has no steps at all.
  - `layers(steps: PlanStep[]): PlanStep[][]`, a topological order in which each inner array can run in parallel.

- [ ] **Step 1: Write the failing tests:**
  - `it("accepts a valid plan and layers independent agents together")`: strategy, then paid_media and crm_automation in parallel, then commercial.
  - `it.each([...])("rejects %s")`, with cases: unknown agent `growth_hacker`; `qa_reviewer` as a step; a duplicate agent; a dependency on an agent not in the plan; the cycle `a→b→a`; a missing core agent with no omission; a requested agent omitted with an empty reason; empty steps.
  - `it("accepts a core agent that is omitted with a reason")`
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): validate the Director's plan and order the steps`.

---

### Task 5: Step executor

**Files:**
- Create: `src/worker/core/step.ts`
- Test: `tests/unit/worker-step.test.ts`

**Interfaces:**
- Consumes: `RunStore`, `callModel`, `buildSystemPrompt`, `jsonSchemaFor`, `parseStructured` (3a), and `limits.ts`.
- Produces: `executeStep(deps, spec: StepSpec & { kind: AgentKind; language: OutputLanguage }): Promise<StepResult>`. `StepResult` is one of:
  - `{ status: "completed"; narrative: string | null; data: unknown }`
  - `{ status: "retry"; error: AiErrorCode | "invalid_plan" }`: the host should retry later.
  - `{ status: "failed"; error }`: final.
  - `{ status: "busy" }`: claimed elsewhere.

Order of work:
1. Claim the step. If it is already `completed`, return its stored output. If the claim is refused, return `busy`. If it was refused because `attempt = 3`, return `failed` with the step's last error.
2. Check the run's cost against its ceiling. At or over the ceiling, finish the step `failed` with `cost_ceiling`, without calling the model.
3. Load the agent's active version, build the system prompt and call the model.
4. Map the outcome:
   - ok and parsed: `completed`.
   - `invalid_output` or `truncated`: `incomplete`, then `retry`, or `failed` when this was attempt 3.
   - other retryable errors: `failed` with `retry`, or final on attempt 3.
   - `FINAL` errors: `failed` at once.
   For the `planner` kind, a parsed plan that fails `validatePlan` is `incomplete` with `invalid_plan`. Its reasons go into `error_code`'s companion field `data.reasons`, never into prompts.
5. Finish the step in one call, so the output and the `ai_calls` row are saved together.

The step's narrative is the output's `narrative`. For other kinds it is the `summary` or `objective`. The data is the parsed object.

- [ ] **Step 1: Write the failing tests** with `createFakeStore` and a scripted `callModel`:
  - `it("returns the stored output for a completed step without calling the model")`
  - `it("returns busy and makes no model call when the step is already running")`
  - `it("marks invalid JSON incomplete and asks for a retry, then fails on the third attempt")`
  - `it("fails at once on credits, refused, not_configured and bad_request")`
  - `it("refuses to call the model once the run cost reached its ceiling")`
  - `it("records tokens and cost with the step in one finish call")`
  - `it("rejects a planner output that fails validatePlan as incomplete with invalid_plan")`
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): idempotent, budgeted step execution`.

---

### Task 6: The run state machine

**Files:**
- Create: `src/worker/core/run.ts`
- Test: `tests/unit/worker-run.test.ts`

**Interfaces:**
- Consumes: Tasks 3 to 5, and `Deps`.
- Produces: `advanceRun(deps, runId): Promise<{ state: "done" | "waiting" | "retry_later" }>`. It can be called any number of times: it reads the current state and continues. The stages:
  1. **Guard:** a run that is cancelled or finished is `done`.
  2. **Start:** `queued` becomes `running` with `started_at` set. When there is no `context_snapshot` yet, build and store it.
  3. **Plan:** `plan` step (`director_plan`). Its user message is `renderContext` plus `AVAILABLE AGENTS`, `DELIVERABLE TYPE` with its core agents, and `REQUESTED AGENTS`. `retry` becomes `retry_later`; `failed` makes the run `failed` with the error, and `done`. Store the validated plan.
  4. **Clarify:** if the plan has `questions` and the run has no `answers`, set `questions` and `waiting_for_input`, then call `waitForAnswers`.
     - `pending`: return `waiting`.
     - `timeout`: the run becomes `cancelled` with `no_answer`.
     - `answered`: re-read the run and continue. The answers are added to the context as `CLIENT ANSWERS`.
  5. **Specialists:** in order of `layers(plan.steps)`. Each layer goes through `runner.runSpecialists`, and each specialist's user message gets the context, its task, and its dependencies' narratives and data. Any `failed` makes the run `failed` with that step's error, and `done`. Any `retry` or `busy` returns `retry_later`.
  6. **Consolidate:** `consolidate` step (`director_consolidate`). The user message is the context plus every specialist's narrative and data, labelled by agent key.
  7. **QA:** `qa` step (`qa_reviewer`). The user message is the context plus the brief plus the consolidated narrative and data.
     - `pass`: run `completed`.
     - `blocked`: run `blocked`.
     - `needs_revision` with `revision_count = 0`: run `consolidate_r1` with the QA issues appended, then `qa_r1`; set `revision_count = 1`. The second verdict is final: `pass` becomes `completed`, `needs_revision` becomes `needs_revision`, `blocked` becomes `blocked`.
  8. **Result:** set `result = { narrative, data, appendix: [{ agent, step_key }] }`. The appendix references the specialist steps (whose stored outputs are verbatim), so nothing is regenerated. Also set `qa_verdict` and `finished_at`.

  Before each stage, re-read the run. If it was cancelled, return `done`.

- [ ] **Step 1: Write the failing tests** with the fake store, a scripted model that returns per-agent outputs, and an in-process runner:
  - `it("runs plan, parallel specialists, consolidation and QA to completed")`: asserts the order and that independent specialists share one `runSpecialists` call.
  - `it("pauses as waiting_for_input when the plan has questions, and resumes after answers")`
  - `it("cancels with no_answer when the wait times out")`
  - `it("fails with invalid_plan after three bad plans and runs no specialist")`
  - `it("fails the run when a specialist fails finally, keeping completed steps' outputs")`
  - `it("does one automatic revision on needs_revision and ends needs_revision if QA still disagrees")`
  - `it("ends blocked on a blocked verdict and never completed")`
  - `it("stops between stages when the run was cancelled")`
  - `it("fails with cost_ceiling when the ceiling is reached mid-run")`
  - `it("is idempotent: advancing a completed run changes nothing and calls no model")`
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): resumable run workflow`.

---

### Task 7: Digests

**Files:**
- Create: `src/worker/core/digest.ts`
- Test: `tests/unit/worker-digest.test.ts`
- Modify:
  - `src/lib/files/actions.ts`: after a successful finish, call `request_digest`, then `dispatchDigest`. A failed dispatch leaves the digest `pending` and never fails the upload.
  - `src/lib/knowledge/queries.ts`: add each file's digest status.
  - `src/components/knowledge/documents-panel.tsx` and `data-files-panel.tsx`: a digest status chip (pending, ready, failed) and a "Retry digest" button for editors on failure.
  - `messages/*.json`: `knowledge.digest.*`.

**Interfaces:**
- Consumes: `RunStore.getDigestSource` and `recordDigest`; the `digest` agent; `dispatchDigest` (Task 8; until Task 8 lands, the action calls a local no-op stub with the same signature).
- Produces:
  - `detectLanguage(text): "ar" | "en"`: Arabic when more than 30% of the letters are Arabic.
  - `digestSource(deps, digestId): Promise<"ok" | "failed" | "retry">`. It builds input only from `text_content` (documents) or `summary` and `parsed_preview` (data files), capped at 40,000 characters. It calls the `digest` agent with `language = detectLanguage(source)`, then validates and records the result. Retryable errors return `retry`, up to 3 times through the host.
  - **Ruling for the conflict noted in the 3a review:** the digest language is the source's language. That makes the seed digest prompt and the appended language rule agree.

- [ ] **Step 1: Write the failing tests:**
  - `it("detects Arabic and English sources")`
  - `it("digests a data file from its masked summary only")`: the source contains no raw values, and the model input contains no `@`.
  - `it("records ok with facts and an ai_call")`
  - `it("records failed on a final error and retry on a retryable one")`
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the core, the action hook and the UI chip.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): AI digests of documents and data files`.

---

### Task 8: Trigger.dev tasks, dispatch and the local runner

**Files:**
- Create: `trigger.config.ts`, `src/worker/tasks/run-deliverable.ts`, `src/worker/tasks/run-step.ts`, `src/worker/tasks/digest-file.ts`, `src/lib/jobs/dispatch.ts`, `scripts/run-local-job.ts`
- Test: `tests/unit/jobs-dispatch.test.ts`
- Modify: `.env.example` (`TRIGGER_SECRET_KEY` server-only on Vercel; `JOBS_DISPATCH`), `package.json` scripts (`"worker:dev": "trigger.dev dev"`, `"job:local": "tsx scripts/run-local-job.ts"`)

**Interfaces:**
- **`trigger.config.ts`:** `defineConfig({ project: process.env.TRIGGER_PROJECT_REF!, dirs: ["./src/worker/tasks"], runtime: "node-22", maxDuration: 900, retries: { default: { maxAttempts: 1 } } })`. Retries are controlled by our own step attempts.
  - Verify that the `@/` alias resolves in the Trigger build with `npx trigger.dev@latest deploy --dry-run`. If it does not, add the tsconfig paths, or switch `src/worker` to relative imports, and record that as a ruling.
- **`run-step`:** `task({ id: "run-step", retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 5_000, maxTimeoutInMs: 60_000 }, run })`.
  - It calls `executeStep`.
  - `retry` and `busy` throw, so Trigger backs off and retries.
  - `failed` returns the result, so there is no retry.
  - `completed` returns the output.
- **`run-deliverable`:** `task({ id: "run-deliverable", concurrency: { perKey: 2 }, maxDuration: 3600, run })`. It loops `advanceRun` with:
  - a runner that uses `runStep.batchTriggerAndWait(specs.map(s => ({ payload: s })))` and maps each run's `ok`/`output`/`error` to a `StepResult`;
  - a `waitForAnswers` that creates `wait.createToken({ timeout: "7d" })`, calls `store.setWait`, then `wait.forToken`, and maps `ok` to `answered` and an error to `timeout`.

  `retry_later` uses `wait.for({ seconds: 30 })`, at most 10 times, before failing the run with `upstream`.
- **`digest-file`:** `task({ id: "digest-file", retry: { maxAttempts: 3 }, run })`. It calls `digestSource`, and throws on `retry`.
- **`src/lib/jobs/dispatch.ts`** (server-only; tasks are imported only with `import type`):
  - `dispatchRun(runId, agencyId): Promise<{ ok: boolean; error?: "not_configured" | "dispatch_failed" }>`. It calls `tasks.trigger<typeof runDeliverable>("run-deliverable", { runId }, { idempotencyKey: runId, concurrencyKey: agencyId })`.
  - `dispatchDigest(digestId)`.
  - `completeWait(tokenId)`: `wait.completeToken(tokenId, { answered: true })`.
  - `cancelJob(runId)`: a no-op in 3b, because the worker checks `cancelled` between stages.
  - With `JOBS_DISPATCH=off` (ignored when `VERCEL` is set), each function returns `{ ok: true }` without calling Trigger. That is for e2e and local runs. With no `TRIGGER_SECRET_KEY` it returns `not_configured`.
- **`scripts/run-local-job.ts`:**
  - Arguments: `run <runId>` or `digest <digestId>`.
  - It reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the environment. It refuses unless the URL host is `127.0.0.1` or `localhost`, so it can never touch the hosted project.
  - It runs `advanceRun` until `done` or `waiting`, using an in-process runner (`Promise.all(executeStep)`) and a `waitForAnswers` that returns `"answered"` when `answers` is set and `"pending"` otherwise.

- [ ] **Step 1: Write the failing tests** in `jobs-dispatch.test.ts`, mocking `@trigger.dev/sdk`:
  - `it("returns not_configured without TRIGGER_SECRET_KEY")`
  - `it("skips Trigger when JOBS_DISPATCH=off and VERCEL is unset")`
  - `it("ignores JOBS_DISPATCH=off on Vercel")`
  - `it("triggers run-deliverable with idempotencyKey = runId and concurrencyKey = agencyId")`
  - `it("local runner refuses a non-local Supabase URL")`: export `assertLocalUrl` from the script module.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Then run `npx tsc --noEmit -p .` so the tasks typecheck.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): Trigger.dev tasks, dispatch and local runner`.

---

### Task 9: Run interface, and deliverable types in the admin panel

**Files:**
- Create:
  - `src/lib/runs/{queries,actions,validate}.ts`
  - `src/components/runs/{start-run-dialog,run-detail,step-list,clarification-form,run-status-badge}.tsx`
  - `src/app/[locale]/app/[agencyId]/runs/[runId]/page.tsx`
  - `src/app/[locale]/admin/deliverables/page.tsx`
  - `src/components/admin/deliverable-types-form.tsx`
  - `e2e/runs.spec.ts`
- Modify:
  - `src/app/[locale]/app/[agencyId]/clients/[clientId]/page.tsx`: the "Run a deliverable" button for editors, and the client's 5 latest runs.
  - The admin layout header: an "Agents | Deliverables" nav.
  - `messages/*.json`: `runs.*`, `admin.deliverables.*`.
  - `e2e/helpers.ts`: `runLocalJob(kind, id)`, which spawns `npx tsx scripts/run-local-job.ts` with the local service key from `supabase status` and `AI_FAKE_TRANSPORT=1`.
  - `playwright.config.ts`: `JOBS_DISPATCH: "off"` on the app server.

**Interfaces:**
- Consumes: Task 1 RPCs, `dispatchRun`, `completeWait`.
- Produces:
  - `startRunAction(locale, clientId, input): ActionResult<{ runId }>`. It calls `start_run`, then `dispatchRun`. When dispatch fails, the run stays `queued` and the result is still ok, but the detail page shows "waiting for a worker".
  - `cancelRunAction(locale, runId)`
  - `answerRunAction(locale, runId, answers: string[])`: calls `answer_run`, then `completeWait(token)`.
  - `getRunDetail(runId)`: the run, its steps (narrative, data, status, attempt, tokens, cost, error) and the type name. It never selects prompt text, which is not in these tables anyway.
- **Fake model in e2e:** `cannedOutput("planner")` (3a) plans only `strategy`, which is not enough for `lead_gen_90`'s core agents. Extend `cannedOutput("planner")` to include steps for all ten specialists with no dependencies. `validatePlan` then passes for every type, and `qa` returns `pass`.
- **The detail page shows:**
  - the status badge, type, language and the cost so far;
  - the plan objective and steps;
  - each step with its status, attempts, tokens, cost and error;
  - collapsible narrative and data JSON;
  - the QA verdict and issues;
  - while `waiting_for_input`, the questions with an answer form (editors only);
  - while active, a cancel button (editors only).

  While the run is not finished, the page refreshes every 5 seconds with `router.refresh()`. Viewers see everything read-only.
- **Admin deliverables page:** a table of types with checkboxes for core agents (the active specialists) and an active switch. It saves through `admin_update_deliverable_type`.

- [ ] **Step 1: Write the failing e2e tests:**
  - `test("a strategist starts a lead_gen_90 run; the local worker completes it; steps, cost and QA pass are shown")`
  - `test("a run with clarification questions waits, the strategist answers, and the worker completes it")`. To make the fake planner ask a question, the brief must contain `ASK-QUESTION`. Add that branch to `cannedOutput("planner")` only through a fake-transport check of the user message.
  - `test("a viewer sees the run read-only with no start, answer or cancel controls")`
  - `test("a strategist cancels a queued run and the worker leaves it cancelled")`
  - `test("Arabic run page renders rtl")`
  - `test("an admin changes core agents for paid_ads")`
- [ ] **Step 2: Run** `npx playwright test e2e/runs.spec.ts`, with the local env overrides. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check`, `npx supabase test db` and the full `npm run e2e`. Expected: all PASS.
- [ ] **Step 5: Commit:** `feat(runs): start, follow, answer and cancel deliverable runs`.

---

### Task 10: Docs, owner setup and milestone check

**Files:**
- Modify: `README.md` (rule 6 replaced with the amended text from Global Constraints; new rule 17; owner setup steps for Trigger.dev), `.env.example`

New rule 17: "Background work goes through `src/lib/jobs/dispatch.ts` to Trigger.dev tasks in `src/worker/tasks`. `JOBS_DISPATCH=off` is for e2e only and is ignored when `VERCEL` is set. The local runner refuses non-local databases. Why: runs survive a closed tab, and tests never reach production."

Owner setup steps in the README:
1. Create a Trigger.dev project in an EU region, and put its project ref into `TRIGGER_PROJECT_REF` (in `.env.local` for deploys).
2. In Trigger.dev **Prod**, set the environment variables `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `OPENROUTER_API_KEY`.
3. On Vercel, set `TRIGGER_SECRET_KEY` (the prod secret key) and redeploy.
4. Deploy the worker with `npx trigger.dev@latest deploy --env prod`.
5. Push the migration with `npx supabase db push --remote`.

- [ ] **Step 1: Milestone check.** Run `npm run check`, `npx supabase test db` and `npm run e2e` (with local overrides); all must PASS. Then run `npm run build` and check that `grep -r "SUPABASE_SERVICE_ROLE_KEY\|sb_secret_\|service_role" .next/static` is empty.
- [ ] **Step 2: Commit:** `docs: worker setup and rule 6 amendment`.

**After merge (owner and controller):**
1. The owner completes the Trigger.dev setup steps.
2. Deploy the worker.
3. Push the migration.
4. **Live check:** start a `lead_gen_90` run for a real test client on the cheap test model and close the tab. Then confirm:
   - the run reaches a final status;
   - each step shows tokens and cost;
   - the `ai_calls` rows exist with `run_id` set;
   - uploading a document produces a ready digest.

---

## Out of scope (3c and later)

- **3c:**
  - the Runs list page and history filters;
  - notifications (in-app and email);
  - plans, entitlements, run counting and refunds;
  - manual plan grants;
  - plan-based concurrency;
  - user-requested revision;
  - "retry failed step" with a fresh attempt budget;
  - admin monitoring.
- **M4:** report rendering (tiles, charts, roadmap), editing and versions.
