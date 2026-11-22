# Milestone 3a: Agent Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A platform admin can manage the AI agents (model, limits, active flag, versioned prompts with rollback) in an admin panel and test any agent against a sample input through OpenRouter, with every call's tokens and real cost recorded. The 14 registry entries ship with builder-written prompts.

**Architecture:** Agents and their immutable prompt versions live in Postgres, readable and writable only by platform admins through RLS and admin-only `security definer` RPCs. One server module, `src/lib/ai/`, is the only code that calls a model: it builds the system prompt (editable body plus a fixed output contract and language rule), calls OpenRouter through a swappable transport, maps failures to typed errors, validates structured output with Zod, and returns usage and cost. The admin panel at `/[locale]/admin` uses server actions under the admin's own session. No service-role key is used in 3a.

**Tech Stack:** Existing stack (Next.js 16.4.6, Supabase, next-intl, Zod 4, Vitest, Playwright, pgTAP). No new runtime dependencies: OpenRouter is called with `fetch`, and JSON Schema comes from Zod 4's `z.toJSONSchema`.

**Spec:** `docs/superpowers/specs/2026-11-22-m3-agent-engine-design.md` (read section 10, which overrides earlier sections). Parent: `docs/superpowers/specs/2026-11-16-growpin-saas-design.md` §7.4, §7.5, §7.10.

## Global Constraints

- README architecture rules 1 to 14 hold unchanged in 3a, including rule 6: **no service-role key in app code**.
- Locales are exactly `en` and `ar` (`ar` is `dir="rtl"`); every string goes through next-intl with identical key sets in `messages/en.json` and `messages/ar.json`; only logical direction classes.
- RLS on every new table; `anon` has no access; tables changed by RPCs have no direct write policies; RPC errors are `GP:<code>` from the existing list (no new `GP:` codes in 3a).
- Agents, prompt versions and `ai_calls` are readable only by platform admins (`public.is_platform_admin()`). Prompts never reach an agency user's browser.
- Every admin RPC raises `GP:not_authenticated` with no session and `GP:not_allowed` for anyone who is not a platform admin. Prompt saves, activations and agent setting changes are written to `audit_events` with `agency_id` null.
- Registry: 14 entries. Kinds are exactly `planner`, `specialist`, `consolidator`, `qa`, `digest`. Keys: `director_plan` (planner), `director_consolidate` (consolidator), `qa_reviewer` (qa), `digest` (digest), and specialists `strategy`, `paid_media`, `crm_automation`, `commercial`, `seo`, `content_social`, `b2b_sales`, `analytics`, `cro`, `creative`. Non-specialist entries cannot be deactivated.
- Prompt versions are never edited or deleted; a save adds version `max + 1`; activation (and rollback) only moves `agents.active_version`.
- `ai_calls.purpose` is one of `admin_test`, `digest`, `run_step`. In 3a only `admin_test` rows are written.
- OpenRouter: endpoint `https://openrouter.ai/api/v1/chat/completions`; key from server-only env `OPENROUTER_API_KEY`; every request sends `provider: { data_collection: "deny" }` and asks for usage with cost. The key never appears in a response, error, log or client bundle.
- `AI_FAKE_TRANSPORT=1` selects the fake transport. It is server-only and ignored when `VERCEL` is set.
- AI error codes are exactly: `not_configured`, `rate_limited`, `credits`, `refused`, `upstream`, `network`, `timeout`, `truncated`, `invalid_output`, `bad_request`.
- Before each commit: `npm run check` and `npx supabase test db` pass; for tasks touching UI, `npm run e2e` passes too.

## Review Focus

1. **An admin edits a prompt and deletes the JSON instructions** (or writes it entirely in Arabic). The model must still get the output contract for the agent's kind and the output-language rule, because code appends them. Test: Task 3 (`buildSystemPrompt` keeps the contract for an empty-ish or Arabic body).
2. **The model wraps its JSON in ```json fences, adds a sentence before it, or stops at the token limit.** Fences and surrounding prose are tolerated; a `finish_reason` of `length` is `truncated` and is never parsed as partial data. Tests: Task 2 (truncated) and Task 3 (fences and prose).
3. **An agency owner opens `/en/admin` or calls an admin RPC directly with their own session.** They get a 404 page and `GP:not_allowed`; `agents`, `prompt_versions` and `ai_calls` return no rows to them. Tests: Task 1 (pgTAP) and Task 5 (e2e).
4. **Two saves for the same agent in quick succession.** Versions come out 2 and 3, never a duplicate or a lost version. Test: Task 1 (pgTAP, two saves give versions 2 and 3; the save locks the agent row).
5. **The OpenRouter key is missing, wrong, or out of credits.** The test panel shows a translated reason (`not_configured`, `credits` and so on), records the failed call, and never shows or logs the key. Tests: Task 2 (status mapping, key never in the result) and Task 6 (e2e for the not-configured message).

---

## File Structure

```
supabase/migrations/
  20261122000100_agents.sql          agent_kind enum, agents, prompt_versions, ai_calls, admin RPCs
  20261122000200_seed_agents.sql     14 registry entries + version 1 prompts
supabase/tests/050-agents.test.sql   access, RPC rules, versioning, seed shape
src/lib/ai/
  env.ts           readAiEnv (key, fake flag)
  errors.ts        AiErrorCode, mapHttpError
  transport.ts     Transport type, httpTransport, fakeTransport, selectTransport
  openrouter.ts    callModel
  schemas.ts       Zod output schema per kind, jsonSchemaFor
  structured.ts    parseStructured
  contract.ts      buildSystemPrompt (contract + language rule)
  sample-input.ts  sampleInput(kind, language)
src/lib/admin/
  queries.ts       isPlatformAdmin, listAgents, getAgentDetail
  actions.ts       updateAgentAction, savePromptAction, activatePromptAction, testAgentAction
src/app/[locale]/admin/
  layout.tsx       platform-admin gate (notFound otherwise)
  page.tsx         agents list
  agents/[key]/page.tsx   settings, prompt editor, versions, test panel
src/components/admin/
  agents-table.tsx  agent-settings-form.tsx  prompt-editor.tsx  version-history.tsx  test-panel.tsx
e2e/admin.spec.ts, e2e/helpers.ts (grantPlatformAdmin)
tests/unit/ai-*.test.ts, tests/unit/admin-*.test.ts
```

---

### Task 1: Registry tables and admin RPCs

**Files:**
- Create: `supabase/migrations/20261122000100_agents.sql`, `supabase/tests/050-agents.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerate)

**Interfaces:**
- Consumes: `public.is_platform_admin()`, `private.log_audit(uuid, text, text, text, jsonb)`, test helpers in `supabase/tests/000-helpers.sql`.
- Produces:
  - `create type public.agent_kind as enum ('planner','specialist','consolidator','qa','digest')`.
  - `public.agents (key text pk check (key ~ '^[a-z_]{1,40}$'), kind agent_kind not null, name_en text not null, name_ar text not null, description_en text not null, description_ar text not null, model text not null check (model ~ '^[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._:-]*$' and length(model) <= 100), max_tokens int not null check (max_tokens between 256 and 32000), temperature numeric(3,2) not null check (temperature between 0 and 2), active boolean not null default true, active_version int, sort_order int not null default 0, updated_at timestamptz not null default now(), updated_by uuid references auth.users on delete set null, check (active or kind = 'specialist'))`.
  - `public.prompt_versions (agent_key text references agents on delete cascade, version int check (version >= 1), body text not null check (length(body) between 1 and 60000), note text check (note is null or length(note) <= 500), created_by uuid references auth.users on delete set null, created_at timestamptz not null default now(), primary key (agent_key, version))`.
  - `public.ai_calls (id uuid pk default gen_random_uuid(), purpose text not null check (purpose in ('admin_test','digest','run_step')), agency_id uuid references agencies on delete set null, client_id uuid references clients on delete set null, agent_key text, prompt_version int, model text not null, tokens_in int not null default 0, tokens_out int not null default 0, cost_usd numeric(12,6), latency_ms int not null default 0, outcome text not null check (outcome ~ '^[a-z_]{1,32}$'), created_by uuid references auth.users on delete set null, created_at timestamptz not null default now())`.
  - RLS on all three; one select policy each, `using (public.is_platform_admin())`. Grant select only to authenticated.
  - `public.admin_update_agent(_key text, _model text, _max_tokens int, _temperature numeric, _active boolean) returns void`. Not found: `GP:not_found`. Deactivating a non-specialist, or a bad value, gives `GP:invalid_input` (catch `check_violation` and re-raise as `GP:invalid_input`). Audit `agent.updated` with the changed values.
  - `public.admin_save_prompt(_key text, _body text, _note text, _activate boolean) returns int`. Locks the agent row (`select ... for update`), inserts version `coalesce(max, 0) + 1`, sets `active_version` when `_activate`, returns the version. Empty or over-long body: `GP:invalid_input`. Audit `prompt.saved` with `{agent, version, activated}`.
  - `public.admin_activate_prompt(_key text, _version int) returns void`. Unknown version: `GP:not_found`. Audit `prompt.activated` with `{agent, version, previous}`.
  - `public.admin_record_test_call(_agent text, _version int, _model text, _tokens_in int, _tokens_out int, _cost numeric, _latency int, _outcome text) returns uuid`. Inserts an `ai_calls` row with purpose `admin_test`, agency and client null and `created_by = auth.uid()`; returns its id.
  - All four RPCs: `security definer set search_path = ''`; first `GP:not_authenticated`, then `GP:not_allowed` unless `is_platform_admin()`; `revoke execute ... from public, anon; grant execute ... to authenticated`.

- [ ] **Step 1: Write the failing test** `050-agents.test.sql`. Fixtures: `admin` (inserted into `platform_admins`), `ownerA` (owner of an agency, not an admin), plus one test agent inserted as postgres (`key 'test_spec'`, kind specialist, version 1, active_version 1) and one `qa` agent `test_qa`. Assertions:

```sql
as ownerA: is_empty(select from agents); is_empty(select from prompt_versions); is_empty(select from ai_calls)
as ownerA: throws_ok(admin_save_prompt('test_spec','x',null,true), 'GP:not_allowed')
as ownerA: throws_ok(admin_update_agent('test_spec','a/b',1000,0.5,true), 'GP:not_allowed')
as ownerA: throws_ok(admin_activate_prompt('test_spec',1), 'GP:not_allowed')
as ownerA: throws_ok(admin_record_test_call('test_spec',1,'a/b',1,1,0.01,10,'ok'), 'GP:not_allowed')
anon:      throws_ok(admin_save_prompt(...))  -- no execute grant
as admin:  isnt_empty(select from agents where key='test_spec')
as admin:  results_eq(admin_save_prompt('test_spec','v2 body','first edit',false), 2)
as admin:  results_eq(admin_save_prompt('test_spec','v3 body',null,true), 3)
           results_eq(select active_version from agents where key='test_spec', 3)
as admin:  lives_ok(admin_activate_prompt('test_spec',1))      -- rollback
           results_eq(select active_version ..., 1)
           results_eq(select count(*) from prompt_versions where agent_key='test_spec', 3)  -- nothing deleted
as admin:  throws_ok(admin_activate_prompt('test_spec',99), 'GP:not_found')
as admin:  throws_ok(admin_save_prompt('test_spec','',null,false), 'GP:invalid_input')
as admin:  throws_ok(admin_save_prompt('nope','x',null,false), 'GP:not_found')
as admin:  throws_ok(admin_update_agent('test_spec','Not A Model',1000,0.5,true), 'GP:invalid_input')
as admin:  throws_ok(admin_update_agent('test_spec','a/b',100,0.5,true), 'GP:invalid_input')   -- max_tokens < 256
as admin:  throws_ok(admin_update_agent('test_qa','a/b',1000,0.5,false), 'GP:invalid_input')  -- non-specialist stays active
as admin:  lives_ok(admin_update_agent('test_spec','anthropic/claude-x',2000,0.3,false))
as admin:  throws_ok(insert into prompt_versions ...), throws_ok(update agents set model=...)  -- 42501, RPC only
as admin:  isnt_empty(admin_record_test_call(...)); isnt_empty(select from ai_calls where purpose='admin_test')
as postgres: isnt_empty(select from audit_events where action in ('prompt.saved','prompt.activated','agent.updated') and agency_id is null)
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL in `050-agents` (relation `agents` does not exist).
- [ ] **Step 3: Write the migration** with the objects in Interfaces.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: all PASS (the 298 earlier assertions included).
- [ ] **Step 5: Regenerate types** with `npm run db:types`, then run `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit** `git add supabase src/lib/supabase/database.types.ts && git commit -m "feat(db): agent registry, prompt versions and AI call log"`

---

### Task 2: OpenRouter module

**Files:**
- Create: `src/lib/ai/env.ts`, `src/lib/ai/errors.ts`, `src/lib/ai/transport.ts`, `src/lib/ai/openrouter.ts`
- Test: `tests/unit/ai-openrouter.test.ts`, `tests/unit/ai-boundary.test.ts`
- Modify: `.env.example` (add `OPENROUTER_API_KEY=` with a comment: server-only, set on Vercel, use a key with a spending limit)

**Interfaces:**
- Produces:
  - `readAiEnv(source: Record<string, string | undefined>): { apiKey: string | null; fake: boolean }`. `fake` is true only when `AI_FAKE_TRANSPORT === "1"` and `VERCEL` is unset. A blank key is `null`.
  - `type AiErrorCode = "not_configured" | "rate_limited" | "credits" | "refused" | "upstream" | "network" | "timeout" | "truncated" | "invalid_output" | "bad_request"`.
  - `mapHttpError(status: number): AiErrorCode`: 401 → `not_configured`; 402 → `credits`; 403 → `refused`; 408 → `timeout`; 429 → `rate_limited`; other 4xx → `bad_request`; 5xx → `upstream`.
  - `type Transport = (body: unknown, o: { apiKey: string; signal: AbortSignal }) => Promise<{ status: number; json: unknown }>`; `httpTransport` (POST to the endpoint with `Authorization: Bearer`, `Content-Type: application/json`, `X-Title: GrowPin AI`); `fakeTransport` (returns status 200, a chat-completion body whose content is the canned valid output for the schema name in `response_format.json_schema.name`, `finish_reason: "stop"`, usage `{prompt_tokens: 100, completion_tokens: 50, cost: 0.0001}`; the canned outputs come from `cannedOutput(kind)` in Task 3, so in this task it returns `{}` for unknown names); `selectTransport(env)` returns the fake one when `env.fake`.
  - `type ModelRequest = { model: string; system: string; user: string; maxTokens: number; temperature: number; jsonSchema?: { name: string; schema: object } }`.
  - `type ModelUsage = { tokensIn: number; tokensOut: number; costUsd: number | null }`.
  - `type ModelResult = { ok: true; text: string; usage: ModelUsage; latencyMs: number } | { ok: false; error: AiErrorCode; usage: ModelUsage | null; latencyMs: number }`.
  - `callModel(req: ModelRequest, o?: { transport?: Transport; env?: { apiKey: string | null; fake: boolean }; timeoutMs?: number }): Promise<ModelResult>`. Defaults: env from `readAiEnv(process.env)`, transport from `selectTransport`, timeout 55,000 ms.

Request body: `{ model, messages: [{role:"system",content:system},{role:"user",content:user}], max_tokens, temperature, provider: { data_collection: "deny" }, usage: { include: true }, response_format?: { type: "json_schema", json_schema: { name, strict: true, schema } } }`. Before writing `httpTransport`, check these field names and the usage `cost` field against OpenRouter's API reference (https://openrouter.ai/docs/api-reference/overview). Where it differs, follow the docs and note it in the report.

Mapping rules, in order:
1. No key and not fake → `not_configured`, with no transport call.
2. Abort by timeout → `timeout`; a thrown fetch error → `network`.
3. A non-2xx status → `mapHttpError`.
4. A 200 body carrying an `error` object → `mapHttpError(error.code)` when numeric, else `upstream`.
5. `finish_reason === "length"` → `truncated`, with usage kept.
6. Empty content → `invalid_output`.

Usage comes from `usage.prompt_tokens`, `usage.completion_tokens` and `usage.cost` (null when absent). Nothing in a result includes the API key or the raw request.

- [ ] **Step 1: Write the failing tests.** In `ai-openrouter.test.ts`, use a recording fake transport:
  - `it("returns not_configured without calling the transport when no key is set")`
  - `it("sends provider data_collection deny, usage include, max_tokens and the json_schema response_format")`, asserting on the recorded body.
  - `it.each([[401,"not_configured"],[402,"credits"],[403,"refused"],[408,"timeout"],[429,"rate_limited"],[400,"bad_request"],[502,"upstream"]])("maps HTTP %i to %s")`
  - `it("maps an error object inside a 200 body")`
  - `it("returns truncated when finish_reason is length and keeps usage")`
  - `it("returns text, tokens and cost on success")`, expecting `{ok:true, text:"hi", usage:{tokensIn:10,tokensOut:5,costUsd:0.0012}}`
  - `it("returns timeout when the transport never answers")`, with `timeoutMs: 20`
  - `it("returns network when the transport throws")`
  - `it("never puts the api key in the result")`, checking that `JSON.stringify(result)` does not contain the key for a success and for a 401
  - `it("readAiEnv ignores AI_FAKE_TRANSPORT when VERCEL is set")`

  In `ai-boundary.test.ts`, scan `src/` files:
  - `it("only src/lib/ai/env.ts reads OPENROUTER_API_KEY")`
  - `it("no client component imports @/lib/ai")`: a file containing `"use client"` must not import from `@/lib/ai`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/ai-openrouter.test.ts tests/unit/ai-boundary.test.ts`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** the four files per Interfaces.
- [ ] **Step 4: Run** the same command, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/lib/ai tests/unit/ai-*.test.ts .env.example && git commit -m "feat(ai): OpenRouter module with typed errors, usage and cost"`

---

### Task 3: Output schemas, structured parsing, system prompt contract, sample inputs

**Files:**
- Create: `src/lib/ai/schemas.ts`, `src/lib/ai/structured.ts`, `src/lib/ai/contract.ts`, `src/lib/ai/sample-input.ts`
- Modify: `src/lib/ai/transport.ts` (the fake transport uses `cannedOutput`)
- Test: `tests/unit/ai-structured.test.ts`, `tests/unit/ai-contract.test.ts`

**Interfaces:**
- Consumes: `AgentKind` (`"planner" | "specialist" | "consolidator" | "qa" | "digest"`, from the regenerated database types).
- Produces:
  - In `schemas.ts`, Zod schemas from parent spec §7.5:
    - `origin`: `"client_data" | "target" | "assumption" | "benchmark" | "unknown"`.
    - `sourceRef`: `{ kind: "profile" | "document" | "data_file" | "website" | "none", ref: string | null }`.
    - `metric`: `{ label, value: number | null, unit: string | null, period: string | null, origin, source: sourceRef, rationale: string | null, needs: string | null }`. A refine requires `needs` when `origin` is `unknown`, and `rationale` for `target`, `assumption` and `benchmark`.
    - `chart`: `{ type: "funnel" | "bar" | "stacked_bar" | "line" | "donut" | "table", title, series: [{ name, origin, points: [{ label, value: number | null }] }] }`.
    - `roadmapItem`: `{ workstream, item, start_week: int 1..52, end_week: int ≥ start_week, owner, depends_on: string | null }`.
    - `calendarItem`: `{ date: ISO date, channel, format, topic }`.
    - `specialistOutput`: `{ narrative: string (min 1), data: { metrics[], charts[], roadmap[], calendar[], risks: string[], assumptions: string[], data_gaps: string[] } }`. Every array defaults to `[]`.
    - `consolidatorOutput`: the same shape as `specialistOutput`.
    - `plannerOutput`: `{ objective, gaps: string[], assumptions: string[], questions: string[], steps: [{ agent: string, task, depends_on: string[], rationale }], omissions: [{ agent, reason }] }`.
    - `qaOutput`: `{ verdict: "pass" | "needs_revision" | "blocked", summary, issues: [{ severity: "critical" | "major" | "minor", location, problem, fix }], number_checks: [{ label, claimed_origin, verified: boolean, note }] }`.
    - `digestOutput`: `{ facts: [{ text, source: { page: int | null, sheet: string | null, column: string | null, url: string | null } }] }`.
  - `outputSchemaFor(kind: AgentKind): z.ZodType` and `jsonSchemaFor(kind): { name: string; schema: object }`. The name is `growpin_<kind>` and the schema comes from `z.toJSONSchema`.
  - `cannedOutput(kind: AgentKind): unknown`: a small valid object per kind. Its narrative or summary contains the literal `FAKE-MODEL-OUTPUT` so e2e can find it.
  - `parseStructured(kind: AgentKind, text: string): { ok: true; data: unknown } | { ok: false; error: "invalid_output"; issues: string[] }`. It takes the first ```json fenced block if there is one, otherwise the span from the first `{` to the last `}`. It then parses the JSON and validates it with `outputSchemaFor(kind)`. `issues` holds at most 10 Zod issue paths and messages.
  - `type OutputLanguage = "en" | "ar"`; `buildSystemPrompt(o: { body: string; kind: AgentKind; language: OutputLanguage }): string`. It returns `body.trim() + "\n\n" + OUTPUT_CONTRACT[kind] + "\n\n" + LANGUAGE_RULE[language]`. Both constants are fixed English text in `contract.ts`.
    - `OUTPUT_CONTRACT[kind]` says the reply must be one JSON object matching the kind's schema (it names every field). It covers the evidence rules: every number carries an origin; use `unknown` with `needs` instead of inventing; never claim to have read a source not present in the input.
    - `LANGUAGE_RULE.ar` asks for marketing-grade Modern Standard Arabic for all prose, keeping brand, product and platform names and JSON keys and enum values as given.
    - `LANGUAGE_RULE.en` asks for clear professional English.
  - `sampleInput(kind: AgentKind, language: OutputLanguage): string`: a fixed fictional client, with no real company names. The client is "Sahel Smile Dental" in Cairo, a B2C local clinic. The input includes:
    - a profile with source labels, budget EGP 60,000 a month, and two missing fields
    - one document excerpt and one masked data-file summary of ad spend and leads by month
    - a brief: 90-day lead generation plan
    - per kind: for `planner`, the list of available agent keys; for `consolidator`, two short specialist outputs; for `qa`, a draft consolidated output with one number wrongly tagged `client_data`; for `digest`, a document text of about 300 words.
    The brief and labels are in the requested language.

- [ ] **Step 1: Write the failing tests.**

  `ai-structured.test.ts`:
  - `it.each(kinds)("cannedOutput(%s) passes its own schema")`
  - `it("parses JSON inside a json code fence with prose around it")`
  - `it("parses a bare object with a sentence before it")`
  - `it("rejects invalid JSON as invalid_output")`
  - `it("rejects a metric with origin unknown and no needs")`
  - `it("rejects a roadmap item that ends before it starts")`
  - `it("rejects a qa verdict outside pass, needs_revision and blocked")`
  - `it("jsonSchemaFor returns a named object schema for every kind")`

  `ai-contract.test.ts`:
  - `it.each(kinds)("buildSystemPrompt appends the %s contract even when the body is one word")`
  - `it("keeps the contract and Arabic language rule for an Arabic body")`
  - `it("the en and ar rules differ and the ar rule names Modern Standard Arabic")`
  - `it.each(kinds × languages)("sampleInput(%s, %s) is non-empty and mentions no real brand")`, using a small deny-list: `Google Ads` is allowed as a platform name, real clinic names are not
- [ ] **Step 2: Run** `npx vitest run tests/unit/ai-structured.test.ts tests/unit/ai-contract.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the four modules, and wire `cannedOutput` into `fakeTransport`. The fake response content is `JSON.stringify(cannedOutput(kind))`, with the kind taken from the schema name.
- [ ] **Step 4: Run** the same tests, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ai): output schemas, structured parsing and system prompt contract"`

---

### Task 4: The 14 starting agents and their prompts

**Files:**
- Create: `supabase/migrations/20261122000200_seed_agents.sql`
- Modify: `supabase/tests/050-agents.test.sql` (seed assertions)

**Interfaces:**
- Consumes: the tables from Task 1 and the output contract in Task 3 (prompts must not repeat the JSON field list, because code appends it).
- Produces: 14 `agents` rows with `active_version = 1`, plus one `prompt_versions` row each (version 1, `created_by` null, note `'Initial version'`). Each row has these columns:
  - **Model:** check the public list (`curl -s https://openrouter.ai/api/v1/models`). Use the newest `anthropic/claude-sonnet-*` ID for `director_plan`, `director_consolidate` and `qa_reviewer`. Use the newest `anthropic/claude-haiku-*` ID for `digest`. Use the Sonnet ID for the specialists. Record the IDs you chose in the report.
  - **max_tokens:** `director_plan` 4000, `director_consolidate` 12000, `qa_reviewer` 4000, `digest` 3000, specialists 8000.
  - **temperature:** `qa_reviewer` 0.1, `digest` 0.1, the two Director entries 0.3, specialists 0.5.
  - **sort_order:** in the order listed in Global Constraints.
  - **Names and descriptions:** `name_en`, `name_ar`, `description_en` and `description_ar` (one sentence) for each.

**What every prompt body must contain** (write each in English, 300 to 900 words, as the role's own instructions):
1. **Role and audience.** State who the agent is, and that its output goes to a marketing agency that will deliver it to its client in Egypt or the wider Arab region.
2. **Inputs.** Say what the input holds: a client profile with source labels, document excerpts, masked data-file summaries, website text, the brief, and dependency outputs. Say that sources not present were not read.
3. **Evidence rules.**
   - Use only facts present in the input.
   - Label every number as `client_data` only when it appears in the client's data.
   - Use `target` for a goal and `assumption` for a stated guess.
   - Use `benchmark` only when naming its basis.
   - Use `unknown` plus what data would resolve it, instead of inventing a number.
   - Never imply having read an ad account, a website page or a file that is not in the input.
4. **The role's craft.** Give the concrete frameworks and the deliverable parts this role owns, from the parent spec §7.4 table. Examples:
   - Paid Media: campaign structure, budget split by platform, bidding, creative test matrix.
   - Content & Social: pillars, posting mix, a dated calendar.
   - Commercial: unit economics, pricing, lead qualification, margin sanity checks, and the conditions in FR-11.
5. **Market fit.** Cover realistic channels and costs for the Egyptian and Gulf markets (for example Meta, Google, TikTok, Snapchat in the Gulf, WhatsApp as a sales channel), with currency stated explicitly.

**Kind-specific rules:**
- `director_plan`:
  - Always include the deliverable type's core agents and every agent the user explicitly requested.
  - Explain every omission in `omissions`.
  - Include `commercial` whenever pricing, revenue, margin, conversion or qualification materially matters.
  - Ask clarifying `questions` only for what cannot responsibly be assumed.
  - Use only agent keys from the provided list, and avoid dependency cycles.
- `director_consolidate`:
  - Write the integration narrative and merge the specialists' data.
  - Never reproduce or rewrite the specialist sections, because they are appended verbatim.
  - Resolve conflicting numbers by keeping both, with their origins, and noting the conflict.
- `qa_reviewer`:
  - Review the actual final output against the brief and the input evidence.
  - Check that each `client_data` number exists in the input.
  - Return `blocked` when a critical dependency makes responsible completion impossible.
  - An honest refusal to fabricate is never a `pass`.
  - Be specific: give a location, the problem and a fix.
- `digest`:
  - Extract the key business facts from one document or data summary.
  - Attach a source location to every fact.
  - Never add facts that are not in the text.

Write the bodies in the migration with dollar quoting (`$p$ ... $p$`), so the text needs no escaping.

- [ ] **Step 1: Add the failing assertions** to `050-agents.test.sql` (as postgres):
  - `results_eq(select count(*) from agents, 14)`.
  - Counts by kind: planner 1, consolidator 1, qa 1, digest 1, specialist 10.
  - `is_empty(select key from agents a where active_version is null or not exists (select 1 from prompt_versions p where p.agent_key=a.key and p.version=a.active_version))`.
  - `is_empty(select key from agents where name_ar = name_en or name_ar !~ '[؀-ۿ]')`.
  - `is_empty(select agent_key from prompt_versions where length(body) < 1500)`.
  - The exact key set, checked with `set_eq`.
- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL (count 0).
- [ ] **Step 3: Write the seed migration** with the 14 rows and their prompt bodies.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ai): seed the 14 agents with their starting prompts"`

---

### Task 5: Admin panel: gate, agent list, settings, prompt versions

**Files:**
- Create: `src/lib/admin/queries.ts`, `src/lib/admin/actions.ts`
- Create: `src/app/[locale]/admin/layout.tsx`, `src/app/[locale]/admin/page.tsx`, `src/app/[locale]/admin/agents/[key]/page.tsx`
- Create: `src/components/admin/agents-table.tsx`, `agent-settings-form.tsx`, `prompt-editor.tsx`, `version-history.tsx`
- Modify: `src/components/app-shell/user-menu.tsx` (a "Platform admin" item, shown only to platform admins), `messages/en.json`, `messages/ar.json` (new `admin` namespace), `e2e/helpers.ts`
- Test: `e2e/admin.spec.ts`, `tests/unit/admin-validate.test.ts`

**Interfaces:**
- Consumes: Task 1 RPCs and tables; `requireUser(locale, path)`, `resolveLocale`, `createSupabaseServerClient`, `toErrorCode`, `ActionResult`; shadcn `ui/*` components.
- Produces:
  - `isPlatformAdmin(): Promise<boolean>`, which calls RPC `is_platform_admin`.
  - `listAgents(): Promise<AgentRow[]>`, ordered by `sort_order`.
  - `getAgentDetail(key: string): Promise<{ agent: AgentRow; versions: PromptVersionRow[] } | null>`, with versions newest first.
  - `agentSettingsSchema` (Zod, in `actions.ts` or a sibling `validate.ts`) mirrors the DB checks: model regex, max tokens 256..32000, temperature 0..2.
  - Server actions:
    - `updateAgentAction(locale, key, input): Promise<ActionResult>`
    - `savePromptAction(locale, key, { body, note, activate }): Promise<ActionResult<{ version: number }>>`
    - `activatePromptAction(locale, key, version): Promise<ActionResult>`

    Each validates its input, calls the RPC, then calls `revalidatePath` for the admin pages.
  - `grantPlatformAdmin(email: string)` in `e2e/helpers.ts`: reads `SERVICE_ROLE_KEY` and `API_URL` from `npx supabase status -o env`, looks the user up with `auth.admin.listUsers`, then inserts into `platform_admins` with supabase-js. This is test code only and never imported by `src/`.

The admin layout runs `requireUser(locale, "/admin")`, then `isPlatformAdmin()`, and calls `notFound()` when false. It uses its own simple shell, with a header link back to `/app` and the locale and theme switches, and no agency sidebar.

The list page shows a table of agents: name in the active locale, kind, model, max tokens, active badge and active version. Each row links to the agent page.

The agent page has four parts:
- **Settings form:** model, max tokens, temperature, and an active switch, which is disabled for non-specialists.
- **Prompt editor:** shows the active version's body in a monospace textarea with `dir="auto"`. It has a note field, "Save as new version" and "Save and activate".
- **Version history:** version, note, author, date, an "Active" badge, a "View" button that loads the body read-only into a dialog, and "Activate" for any other version (labelled as a rollback when older).
- **Errors:** shown with the existing translated error messages.

All copy goes in the `admin` namespace in both locales. Arabic copy is plain Modern Standard Arabic.

- [ ] **Step 1: Write the failing tests.**

  In `admin-validate.test.ts`:
  - `it("accepts anthropic/claude-sonnet-4.5 and meta-llama/llama-3.1-8b-instruct:free")`
  - `it("rejects a model with spaces or no slash")`
  - `it("rejects max tokens 100 and temperature 2.5")`

  In `e2e/admin.spec.ts`:
  - `test("a non-admin agency owner gets a 404 at /en/admin and sees no admin menu item")`
  - `test("an admin edits an agent's max tokens and the list shows the new value")`
  - `test("an admin saves and activates a new prompt version, then rolls back to version 1")`. After saving, versions 2 and 1 are listed with 2 active. After activating 1, it is active and version 2 is still listed.
  - `test("the admin panel renders in Arabic with dir=rtl and translated headings")`

  Each test signs up a fresh user, and calls `grantPlatformAdmin` where needed.
- [ ] **Step 2: Run** `npx vitest run tests/unit/admin-validate.test.ts`, then `npx playwright test e2e/admin.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the queries, actions, layout, pages, components and messages.
- [ ] **Step 4: Run** `npm run check`, `npx supabase test db` and `npm run e2e`. Expected: all PASS, including `messages.test.ts` key parity and `logical-css.test.ts`.
- [ ] **Step 5: Commit** `git commit -m "feat(admin): platform admin panel for agents and prompt versions"`

---

### Task 6: Test an agent from the admin panel, docs and milestone check

**Files:**
- Create: `src/components/admin/test-panel.tsx`
- Modify: `src/lib/admin/actions.ts` (`testAgentAction`), `src/app/[locale]/admin/agents/[key]/page.tsx` (adds the panel, plus `export const maxDuration = 60`)
- Modify: `messages/en.json`, `messages/ar.json`, `playwright.config.ts` (add `AI_FAKE_TRANSPORT: "1"` to the app server env), `README.md`, `.env.example`
- Test: `tests/unit/admin-test-action.test.ts`, `e2e/admin.spec.ts`

**Interfaces:**
- Consumes: `callModel`, `buildSystemPrompt`, `jsonSchemaFor`, `parseStructured`, `sampleInput`, and RPC `admin_record_test_call`.
- Produces: `testAgentAction(locale, key: string, version: number, language: "en" | "ar"): Promise<ActionResult<TestOutcome>>`, where `TestOutcome = { outcome: "ok" | AiErrorCode; text: string | null; parsed: unknown | null; issues: string[]; usage: ModelUsage | null; latencyMs: number; model: string }`.

`testAgentAction` works in this order:
1. Check that the caller is a platform admin; otherwise return `not_allowed`.
2. Load the agent and the chosen version's body.
3. Build the system prompt, using `sampleInput(kind, language)` as the user message.
4. Call `callModel` with the agent's model, max tokens and temperature, plus `jsonSchemaFor(kind)`.
5. On `ok`, run `parseStructured`. A parse failure gives `outcome: "invalid_output"`, keeps the raw text and fills `issues`.
6. Record the call with `admin_record_test_call`, whatever the outcome.
7. Return the outcome.

A failure to record is logged with only the agent key and outcome, and does not hide the result. The action works on any version, not only the active one, so an admin can try a draft before activating it.

The test panel on the agent page has a version picker (default: active), an output-language picker, and a "Run test" button with a pending state. It shows:
- the outcome as a translated message for every `AiErrorCode` (the `not_configured` message tells the admin to set `OPENROUTER_API_KEY` on the server)
- tokens in and out, cost in USD to 4 decimal places, latency, model
- the narrative (or the summary or plan objective) rendered as plain text with `dir="auto"`
- the validated JSON, pretty-printed and collapsible
- the issue list on `invalid_output`

README changes:
- Add rule 15: "Model calls go only through `src/lib/ai/`; `OPENROUTER_API_KEY` is server-only; `AI_FAKE_TRANSPORT` is for e2e only and is ignored when `VERCEL` is set. Why: one audited path for AI cost and keys."
- Add rule 16: "Agents, prompt versions and AI call records are readable and writable only by platform admins. Why: prompts are GrowPin's product and never reach agency browsers."
- Under hosted setup, add the owner steps: set `OPENROUTER_API_KEY` on Vercel, and make yourself a platform admin with `insert into platform_admins (user_id) select id from auth.users where email = '<your email>';` in the Supabase SQL editor.

- [ ] **Step 1: Write the failing tests.**

  `admin-test-action.test.ts` mocks the Supabase client and injects a transport through a module-level seam (`setTransportForTests` in `openrouter.ts`, exported only for tests):
  - `it("returns not_allowed for a non-admin and makes no model call")`
  - `it("records a successful call with tokens and cost and returns parsed output")`
  - `it("returns invalid_output with issues and raw text when the model's JSON fails the schema, and still records the call")`
  - `it("returns credits on HTTP 402 and records outcome credits")`
  - `it("uses the chosen non-active version's body")`

  `e2e/admin.spec.ts`, which runs with the fake transport:
  - `test("an admin runs a test for the strategy agent and sees FAKE-MODEL-OUTPUT, tokens and cost")`
  - `test("the test panel works in Arabic")`
- [ ] **Step 2: Run** `npx vitest run tests/unit/admin-test-action.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the action, the panel, the messages, the Playwright env, the README and `.env.example`.
- [ ] **Step 4: Milestone check.** Run `npm run check`, `npx supabase test db`, `npm run e2e`. Expected: all PASS. Also check that there are no client-bundle leaks: run `npm run build`, then confirm that `grep -r "OPENROUTER_API_KEY\|You are the" .next/static` finds nothing.
- [ ] **Step 5: Commit** `git commit -m "feat(admin): test an agent against a sample input with cost capture"`

**After merge (owner and controller, not the implementer):**
1. Push the migrations with `npx supabase db push --remote`.
2. The owner sets `OPENROUTER_API_KEY` on Vercel and redeploys.
3. The owner makes themselves a platform admin.
4. Live check: run a test for `strategy` in English and in Arabic, and for `qa_reviewer`. Confirm in each case that the output validates, the cost shows, and an `ai_calls` row exists.

---

## Out of scope (later slices)

- **3b:** Trigger.dev worker, service-role key confined to `src/worker/` (rule 6 amendment), digests, runs and steps, the Director plan, specialists, consolidation, QA, retries, the cost ceiling, the clarification pause.
- **3c:** run history UI, notifications, plans, entitlements, run counting, manual plan grants, admin monitoring.
- Deliverable-type configuration in the admin panel arrives with 3b, where it is first used.
