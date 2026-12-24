# CRM and ERP Connections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read sales totals from a project's HubSpot or Odoo with a key the client creates, and give them to the AI team with their source and date.

**Architecture:** The website only writes a row (`client_systems`) and its key into Vault through database functions. The worker claims rows that are due, reads the system with one reader per provider, turns the answers into totals with plain functions, and stores only those. A run refreshes old figures before it takes its context snapshot, and never waits more than 60 seconds.

**Tech Stack:** Supabase (Postgres, RLS, Vault, pgTAP), the TypeScript worker, `undici`, Next.js 16.4.6, next-intl, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-crm-erp-connections-design.md`

## Global Constraints

- Read-only. Nothing is ever written to Odoo or HubSpot.
- GrowPin stores totals only: never deals, customers, contacts, salespeople or deal names.
- The key and the Odoo sign-in name live only in Vault, are read only by the worker, and never appear in a log, an error or a browser.
- The website never calls Odoo or HubSpot (README rule 17).
- An Odoo address goes through `src/lib/website/guard.ts`, must be `https` (except an allow-listed e2e host), and redirects are not followed.
- Money is never converted, and currencies are never added together. A total that is not available is `null` with a reason, never zero.
- Period: the last 12 full months plus the current month so far, in UTC.
- Fewer than 20 closed deals means `fewDeals: true`.
- Limits: 15 s a request, 5 min a read, 60 s before a run; refresh by hand every 5 min at most; daily refresh; 50,000 deals; HubSpot 3 searches a second, 200 deals a page; context section 6,000 characters.
- Same keys in `messages/en.json` and `messages/ar.json`; logical CSS only; both languages, both themes.
- Before writing website code, read the relevant guide in `node_modules/next/dist/docs/` (AGENTS.md).
- Tests use the local Supabase only, never the hosted project in `.env.local`. Check free disk space before `npm ci`, a build or e2e, and run one of these at a time.
- Commit and push only when the owner says so.

## Review Focus

1. The key works but sees only its own deals (Odoo "own documents only"): totals are zero. The person is told "No deals were found. Check that the key can see everyone's sales", not shown a healthy connection with zeros.
2. The key is replaced or the system disconnected while a read is running: the old read's result is dropped, never saved over the new connection.
3. A system answers with an HTML page, a sign-in redirect or a huge body: a plain reason is shown and the worker carries on.
4. Deals without an amount or a close date: counted where they can be, left out of averages, never a crash or `NaN`.
5. A stage or product name holding an email, a phone number or instructions to the AI: masked, shortened and treated as data.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261229000100_client_systems.sql` | Table, rules, functions, notification kinds |
| `src/lib/systems/figures.ts` | Types and pure calculations, shared by worker and website |
| `src/lib/systems/labels.ts` | Clean a stage or product name |
| `src/lib/systems/actions.ts`, `queries.ts` | Website: connect, refresh, disconnect, list |
| `src/worker/systems/http.ts` | One guarded JSON request; maps failures to codes |
| `src/worker/systems/hubspot.ts`, `odoo.ts` | One reader each |
| `src/worker/systems/read.ts` | Picks the reader, holds the time limit, saves the result |
| `src/components/clients/client-systems.tsx` | The CRM and ERP section |
| `e2e/fixtures/systems-server.mjs` | Pretend HubSpot and Odoo on port 3997 |

The work ships in two releases: **A** (Tasks 1 to 6, HubSpot) and **B** (Tasks 7 and 8, Odoo). The form offers only the providers in `PROVIDERS`, so release A shows HubSpot alone.

Task 2 needs the owner's test accounts. Tasks 1, 3, 4 and 5 do not and can go first. **Neither release goes live before its part of Task 2 is done.**

---

### Task 1: Database

**Files:** Create `supabase/migrations/20261229000100_client_systems.sql`, `supabase/tests/460-client-systems.test.sql`. Regenerate `src/lib/supabase/database.types.ts`.

**Interfaces, produces:**

- Table `public.client_systems`: `id, agency_id, client_id, provider ('hubspot'|'odoo'), status ('checking'|'connected'|'attention'), error_code, address, database, secret_id, key_expires_on date, figures jsonb, figures_at, read_requested_at, next_read_at, failing_since, last_reminder smallint, lease_until, lease_token, connected_by, connected_at`, unique `(client_id, provider)`. Trigger: `private.delete_vault_secret()`.
- Browsers may select only `id, client_id, provider, status, error_code, key_expires_on, figures, figures_at, read_requested_at, connected_at`. The service role may select what `loadKnowledge` needs: `client_id, provider, figures, figures_at`.
- `connect_client_system(_client uuid, _provider text, _address text, _database text, _login text, _key text, _expires_on date) returns uuid`. Replaces a row of the same provider. Vault holds `{"key","login"}` as JSON. HubSpot refuses an address, database or login; Odoo needs all three.
- `request_system_refresh(_id uuid)`: `GP:rate_limited` within 5 minutes of the last request.
- `disconnect_client_system(_id uuid)`.
- `worker_claim_system(_id uuid, _lease_seconds int)` returns `id, client_id, provider, address, database, secret text, token uuid`. With null, the oldest one due (`next_read_at <= now()`), `for update skip locked`; with an id, that one unless it is leased.
- `worker_finish_system(_id uuid, _token uuid, _figures jsonb, _error text) returns boolean`: false, and nothing saved, when the token is not the current one.
- `worker_system_reminders() returns int`: sends the 14 and 3 day reminders.
- Notification kinds `system_attention` and `system_key_expiring`, sent with `private.notify_work(connected_by, agency, client, null, kind, interval '0')`.

**Rules of `worker_finish_system`:**

| Result | Effect |
|---|---|
| Figures | `connected`, error and `failing_since` cleared, next read in 1 day |
| `key_refused`, `access_missing`, `plan_excluded`, `blocked_address` | `attention` at once, no more automatic reads. `key_refused` past `key_expires_on` is saved as `key_expired` |
| `unreachable`, `timeout`, `rate_limited`, `bad_answer` | Next read in 10 minutes and the old figures stay. `attention` at once if nothing was ever read, otherwise after 3 days of failures |

Moving into `attention` from `connected` notifies once and writes `system.attention` to the audit log. A request by hand is always read, whatever the status.

- [ ] **Step 1: Failing pgTAP tests**, one or more for each: an editor connects; a viewer, another agency and support access are refused with `GP:not_allowed`; `anon` has nothing; `select secret_id`, `address` or `database` as a browser user is refused; the secret is gone after disconnect, replace and client deletion; HubSpot with an address and Odoo without one give `GP:invalid_input`; a second refresh within 5 minutes gives `GP:rate_limited`; two claims never return the same row; finishing with an old token returns false and saves nothing; every row of the table above; one notification for each move into `attention`; reminders at 14 and 3 days, once each, and none without a date; no audit row contains the key.
- [ ] **Step 2:** `npx supabase db reset && npx supabase test db supabase/tests/460-client-systems.test.sql`. Expected: FAIL, relation does not exist.
- [ ] **Step 3: Write the migration.** Follow `20261215000200_client_accounts.sql` for checks, grants and audit (`system.connected`, `system.disconnected`). Limits: key 4,096 characters, address 2,048, database and login 200, figures 64 KB. Extend `notifications_kind_check`; `notifications_subject_check` already allows a kind with a client and no link.
- [ ] **Step 4:** `npx supabase db reset && npx supabase test db && npm run db:types`. Expected: all pass.

### Task 2: Check the real systems (needs the owner's test accounts)

**Files:** Create `scripts/probe-system.ts`, `tests/unit/fixtures/systems/*.json`; update the spec's "To confirm" section.

The script takes the key from an environment variable, never an argument, prints field names, counts and status codes only, and writes an answer to a fixture only after its names are replaced.

- [ ] **Step 1: HubSpot.** Confirm the deals search with `properties: ["amount","deal_currency_code","dealstage","pipeline","createdate","closedate","hs_is_closed","hs_is_closed_won"]`: that these names exist and `dealname` is absent. Confirm which permission reads deal pipelines, and that sorting by `hs_object_id` with a `GT` filter pages past 10,000. If it does not, use date ranges as the spec says. Note any default key expiry.
- [ ] **Step 2: Odoo 19.** Confirm `POST /json/2/crm.lead/formatted_read_group` and the same on `sale.report`; that a custom read-only group is enough; the longest key period for a normal user. If grouping is refused, use `search_read` for amounts, stages and dates.
- [ ] **Step 3: Odoo 17 and 18.** Confirm `read_group` through `/jsonrpc`, and the error given on a plan without outside access.
- [ ] **Step 4:** Compare the totals by hand with each system's own report. Tell the owner what matched and what did not. Correct Tasks 4 and 7 if anything differs.

### Task 3: Figures and context

**Files:** Create `src/lib/systems/figures.ts`, `src/lib/systems/labels.ts`, `tests/unit/system-figures.test.ts`. Modify `src/worker/core/{context,types}.ts`, `src/worker/store/supabase-store.ts`, `tests/unit/{worker-context.test.ts,worker-fake-store.ts}`.

**Interfaces, produces:**

```ts
export type Provider = "hubspot" | "odoo";
export type Money = { currency: string; value: number; count: number }; // count: deals with an amount
export type Slice = { count: number; money: Money[] };
export type Part = "pipeline" | "closed" | "revenue" | "products";
export type SystemFigures = {
  version: 1;
  provider: Provider;
  from: string; // YYYY-MM-DD
  to: string;
  open: { pipeline: string | null; stage: string; slice: Slice }[] | null;
  months: { month: string; won: Slice; lost: Slice }[] | null; // 13, oldest first
  winRate: number | null; // 0 to 1
  averageSale: Money[];
  cycleDays: number | null;
  closed: number;
  fewDeals: boolean;
  revenue: { month: string; money: Money[] }[] | null;
  products: { name: string; money: Money[] }[] | null;
  categories: { name: string; money: Money[] }[] | null;
  unavailable: { part: Part; reason: "not_offered" | "access_missing" }[];
  incomplete: boolean;
};
export type Deal = {
  amount: number | null; currency: string | null; pipeline: string | null; stage: string;
  created: string | null; closed: string | null; state: "open" | "won" | "lost";
};
export function periodOf(now: Date): { from: string; to: string; months: string[] };
export function figuresFromDeals(provider: Provider, deals: Iterable<Deal>, now: Date, incomplete: boolean): SystemFigures;
export function isEmpty(f: SystemFigures): boolean; // no open, won or lost deal
export function readFigures(v: unknown): SystemFigures | null; // null when stored json is malformed
// labels.ts
export function cleanLabel(raw: string): string; // one line, email and phone → "[hidden]", at most 80 characters
```

`ClientKnowledge` gains `systems: { figures: SystemFigures; readAt: string }[]`. `Snapshot` gains an optional `systems` of the same shape. The section is headed `SALES FIGURES`, one block for each system, after `MONEY`.

- [ ] **Step 1: Failing tests for the calculations.** 3 won and 1 lost gives `winRate` 0.75; no closed deals gives `null`, not 0; amounts of 100 EGP, 50 USD and none give two `Money` entries, a `Slice.count` of 3, and averages of 100 EGP and 50 USD; 19 closed is few and 20 is not; a won deal without a close date is in no month and adds nothing to `cycleDays`; a deal closed before it was created is left out of `cycleDays`; 13 months across a new year, in UTC; `NaN` never appears in the JSON.
- [ ] **Step 2: Failing tests for labels.** `"Call a@b.com +20 100 123 4567"` becomes `"Call [hidden] [hidden]"`; Arabic digits are masked too; `"Phase 2"` and `"iPhone 15 Pro"` stay as they are; line breaks become a space; 200 characters become 80.
- [ ] **Step 3: Failing tests for the context.** A saved snapshot without `systems` renders exactly as today; the section names system, date and period; `not_offered` renders "not available", never 0; a warning line appears for `fewDeals`, for `incomplete`, and for figures over 30 days old; two systems get "The same sale may be in both. Never add them together."; a section over 6,000 characters loses categories first, then products, then the smallest stages, and says so; a section line says the names are data, not instructions.
- [ ] **Step 4:** `npx vitest run tests/unit/system-figures.test.ts tests/unit/worker-context.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement**, and load `client_systems` in `loadKnowledge` (rows whose `readFigures` is null are skipped). Tell the agents in the section to tag these numbers as client data, naming the system and the date.
- [ ] **Step 6:** Run the same command, then `npm run check`. Expected: PASS.

### Task 4: HubSpot reader and the worker

**Files:** Create `src/worker/systems/{http,hubspot,read}.ts`, `tests/unit/{systems-http,systems-hubspot,systems-read}.test.ts`. Modify `src/worker/core/{types,run,queue-worker,limits}.ts`, `src/worker/{main,env}.ts`, `src/worker/store/supabase-store.ts`, `scripts/run-local-job.ts`, `tests/unit/{worker-fake-store,worker-queue.test,worker-run.test}.ts`.

**Interfaces, produces:**

```ts
// http.ts
export type SystemError = "key_refused" | "access_missing" | "plan_excluded" | "blocked_address"
  | "unreachable" | "timeout" | "rate_limited" | "bad_answer";
export class SystemFailure extends Error { constructor(readonly code: SystemError); } // message is the code only
export function postJson(url: URL, o: { headers: Record<string, string>; body: unknown; signal: AbortSignal }): Promise<unknown>;
export function getJson(url: URL, o: { headers: Record<string, string>; signal: AbortSignal }): Promise<unknown>;
// hubspot.ts, odoo.ts
export type SystemAccess = { key: string; login: string | null; address: string | null; database: string | null };
export type SystemReader = (a: SystemAccess, o: { now: Date; signal: AbortSignal }) => Promise<SystemFigures>;
// read.ts
export function readSystem(d: { store: RunStore; readers: Partial<Record<Provider, SystemReader>> }, id: string | null, limitMs?: number): Promise<"read" | "failed" | "none">;
export function refreshForRun(d: same, clientId: string): Promise<void>; // never throws, at most 60 s
```

`RunStore` gains `claimSystem(id, leaseSeconds)`, `finishSystem(id, token, figures, error)`, `staleSystems(clientId): Promise<string[]>` (connected, figures over a day old) and `systemReminders()`. `Deps` gains optional `refreshSystems?: (clientId: string) => Promise<void>`.

- [ ] **Step 1: Failing tests for `http.ts`** against a local server: a redirect is not followed and the key never reaches its target; 401 is `key_refused`, 403 `access_missing`, 429 `rate_limited`, 5xx `unreachable`; an HTML page and broken JSON are `bad_answer`; a body over 10 MB is stopped; 15 s without an answer is `timeout`; `http:` and private addresses are `blocked_address`; no error text contains the key or the address.
- [ ] **Step 2: Failing tests for HubSpot:** asks only for the listed properties and drops `dealname` if it comes back; pages by `hs_object_id` until fewer than 200 return; sends at most 3 searches a second (fake clock); stage and pipeline names come from the pipelines answer and unknown ids become "Other stage"; past 50,000 deals `incomplete` is true; `revenue`, `products` and `categories` are null with `not_offered`.
- [ ] **Step 3: Failing tests for `read.ts` and its callers:** a result is saved with the claim's token; an unexpected error is saved as `bad_answer` and logged by name only; a read past 5 minutes is `timeout`; a tick reads at most 2 systems at once and one failing leaves the other alone; `stop()` waits for reads; a run refreshes only stale systems before `loadKnowledge`; a refresh that hangs or throws ends after 60 s and the run goes on with the old figures; a run that already has a snapshot does not refresh.
- [ ] **Step 4:** `npx vitest run tests/unit/systems-*.test.ts tests/unit/worker-queue.test.ts tests/unit/worker-run.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement.** `http.ts` uses `checkedUrl`, `fetchAgent` and `allowedAgent` as `read-site.ts` does, with `redirect: "manual"`. The lease is 6 minutes, longer than a read. `HUBSPOT_FAKE_BASE_URL` is read in `src/worker/env.ts` and ignored on a production host, as `META_FAKE_BASE_URL` is. Housekeeping calls `systemReminders()` in its own `try`. `run-local-job.ts` gains `system <id>`.
- [ ] **Step 6:** Run the same command, then `npm run check`. Expected: PASS.

### Task 5: Screens, notifications and privacy

**Files:** Create `src/lib/systems/{actions,queries}.ts`, `src/components/clients/client-systems.tsx`, `tests/unit/systems-action.test.ts`, `e2e/fixtures/systems-server.mjs`, `e2e/systems.spec.ts`. Modify the project page and setup page under `src/app/[locale]/app/[agencyId]/projects/[clientId]/`, `src/lib/notifications/format.ts`, `src/worker/core/notify-email.ts`, `src/lib/privacy/policy.ts`, `src/lib/errors.ts`, `playwright.config.ts` (starts the pretend server, adds `127.0.0.1:3997` to the allowed hosts), `e2e/helpers.ts` (`runLocalJob` takes `"system"` and passes the same settings), both message files, and the tests of each.

**Interfaces, produces:**

```ts
export const PROVIDERS: readonly Provider[] = ["hubspot"]; // Task 7 adds "odoo"
export type ClientSystem = { id: string; provider: Provider; status: "checking" | "connected" | "attention"; error: string | null;
  keyExpiresOn: string | null; figures: SystemFigures | null; readAt: string | null };
export function listClientSystems(clientId: string): Promise<ClientSystem[]>;
export function connectSystemAction(locale: Locale, input: { clientId: string; provider: Provider; key: string; address?: string; database?: string; login?: string; expiresOn?: string }): Promise<ActionResult>;
export function refreshSystemAction(locale: Locale, id: string): Promise<ActionResult>;
export function disconnectSystemAction(locale: Locale, id: string): Promise<ActionResult>;
```

- [ ] **Step 1: Failing unit tests.** The action trims the key, refuses an empty one, and its answer never contains it; both new notification kinds lead to `/app/<agency>/projects/<client>#client-systems` in the bell and the email, with the link text "Open the project"; the privacy test expects the new section `systems` in both languages; `toErrorCode({ message: "GP:rate_limited" })` is `rate_limited` (today it is `unknown`: add it to `GP_CODES` in `src/lib/errors.ts` and to README rule 10).
- [ ] **Step 2: Failing browser tests**, English and Arabic, with `runLocalJob("system", id)` for the read and the pretend server choosing its answer by key: connect and see the totals with "Do these look right?"; a refused key shows its reason and **Replace key**; a key that sees no deals shows the "No deals were found" advice; disconnect removes it; a viewer sees status and totals and no buttons; the setup step can be passed without connecting; the key is nowhere in the page after saving; a run's report context names HubSpot.
- [ ] **Step 3: Build the section.** The steps to create the key stand beside the form; on a phone they come first. The key field is a password field with `autocomplete="off"`. While `checking`, the page asks again every 3 seconds for up to 2 minutes, then says it is taking longer than usual. It replaces the `setup-systems` box on the setup page and follows `client-accounts` on the project page; support access cannot edit (`canWrite(membership.role) && !membership.support`). File upload stays mentioned.
- [ ] **Step 4: Write the texts** in both languages: every error code, the HubSpot steps, "Value of won deals" (never "revenue") for HubSpot, both notifications with their emails, and the privacy section (what is read, what is kept, how to remove it).
- [ ] **Step 5:** `npm run check`, then `npx playwright test systems\.spec notifications\.spec project-setup\.spec`. Expected: PASS.
- [ ] **Step 6: Look at it** in both languages, both themes, desktop and phone width.

### Task 6: Release A, HubSpot

- [ ] **Step 1:** Add README rule 39: what `client_systems` holds, that only totals are kept, that keys stay in Vault and only the worker reads them, and that readers only read. Add `HUBSPOT_FAKE_BASE_URL` to `.env.example` as e2e only.
- [ ] **Step 2:** Run all suites, one heavy one at a time: `npx supabase test db`, `npm run check`, `npm run e2e`.
- [ ] **Step 3:** With the HubSpot part of Task 2 done, connect the test account on the local site and run one real deliverable. Read the report: the figures used are right, tagged as client data, and carry their date.
- [ ] **Step 4:** Show the owner. Commit on their word, push on their word.

### Task 7: Odoo reader

**Files:** Create `src/worker/systems/odoo.ts`, `tests/unit/systems-odoo.test.ts`. Modify `src/worker/main.ts`, `src/lib/systems/figures.ts`, `client-systems.tsx`, `e2e/fixtures/systems-server.mjs`, `e2e/systems.spec.ts`, both message files.

**Interfaces:** consumes `SystemReader`, `postJson` and `cleanLabel`. Produces `readOdoo: SystemReader`, and:

```ts
export const ODOO_READS = {
  "crm.lead": ["formatted_read_group", "read_group"],
  "sale.report": ["formatted_read_group", "read_group"],
  "res.company": ["search_read"], // id and currency_id only
} as const;
export function figuresFromGroups(g: OdooGroups, now: Date): SystemFigures; // OdooGroups: the parsed answers, one array for each query
```

Queries, the same meaning in every version:

| Total | Model and condition | Grouped by |
|---|---|---|
| Open | `crm.lead`: `type=opportunity`, `active=true`, `probability<100` | `stage_id`, `company_id` |
| Won | `crm.lead`: `type=opportunity`, `active=true`, `probability=100`, `stage_id.is_won=true`, `date_closed` in the period | `date_closed:month`, `company_id`, with the average of `day_close` |
| Lost | `crm.lead`: `type=opportunity`, `active=false`, `probability=0`, `date_closed` in the period | `date_closed:month`, `company_id` |
| Revenue | `sale.report`: `state=sale`, `date` in the period, sum of `price_subtotal` | `date:month`, `currency_id` |
| Products, categories | The same | `product_tmpl_id` or `categ_id`, with `currency_id`, top 10 |

- [ ] **Step 1: Failing tests:** the caller refuses any model or function outside `ODOO_READS`, and a test pins that list exactly; Odoo 19 uses `/json/2/` with a Bearer key and `X-Odoo-Database`; a 404 there falls back to `/jsonrpc`, and 401 or 403 does not; an error inside a 200 answer of the old interface becomes `key_refused` or `access_missing`, without Odoo's own text; two companies with different currencies stay apart; the average sales cycle is weighted by the number of deals; no access to `sale.report` gives `revenue: null` with `access_missing` and keeps the pipeline; product names are cleaned; an address with a path, such as `/web`, is reduced to its origin.
- [ ] **Step 2:** `npx vitest run tests/unit/systems-odoo.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**. Ask for `active in (true, false)` where archived records are needed: Odoo hides them otherwise. Grouping covers the companies the key's user can see. Which error means "plan without outside access" comes from Task 2; until it is known it shows as `access_missing`.
- [ ] **Step 4: Screens.** Add `"odoo"` to `PROVIDERS`, the Odoo steps, the four extra fields (address, database name, sign-in name, expiry date), the note that the user may count as a paid one, and the warning: "A standard sales role could also change data in Odoo. GrowPin only reads." Extend the browser tests: connect Odoo, a wrong address, an expired key, and both systems together.
- [ ] **Step 5:** `npm run check`, then `npx playwright test systems\.spec`. Expected: PASS.

### Task 8: Release B, Odoo

- [ ] **Step 1:** All suites, as in Task 6.
- [ ] **Step 2:** With the Odoo part of Task 2 done, connect a real test database for each version available. Name the versions that were not tried.
- [ ] **Step 3:** Show the owner. Commit on their word, push on their word. Update the spec's status.
