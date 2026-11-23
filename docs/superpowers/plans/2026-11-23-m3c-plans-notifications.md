# Milestone 3c: Plans, Limits, Notifications and Run History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agencies see all their runs, are told when a run finishes or needs input (bell and email), and work within plan limits enforced on the server. The platform owner edits plans, grants a plan to any agency by hand, and sees platform-wide run statistics.

**Architecture:**
- Limits are before-insert triggers on `runs`, `clients` and `invitations` that raise `GP:` codes; the worker's per-agency concurrency reads the plan.
- Usage is counted from `runs.counts_toward_usage`; a trigger refunds runs that fail or are cancelled before any specialist completes.
- Notifications are written by a trigger on `runs.status`. The worker only sends the emails, through Resend, from the database queue.

**Tech Stack:** The existing stack. Resend (already a dependency).

**Spec:** `docs/superpowers/specs/2026-11-23-m3c-plans-notifications-design.md`.

## Global Constraints

- **README rules 1 to 17 hold.** Rule 10's list of `GP:` codes gains `limit_runs`, `trial_ended`, `limit_clients`, `limit_seats` (Task 4). Rule 7 holds: admin statistics are metadata only.
- **Seeded plans** (key: runs, clients, seats, concurrent): `trial`: 3 runs in total, 5, 5, 1, `trial_days` 14; `starter`: 30 per month, 5, 3, 1; `agency`: 150 per month, 25, 10, 2; `pilot`: 1000 per month, 100, 50, 2.
- **Enforcement applies only when `auth.uid()` is not null.** Migrations, fixtures run as postgres and the worker are never limited.
- **Every new function:** `security definer`, `set search_path = ''`; admin RPCs call `private.require_platform_admin()` and are audited; worker RPCs are executable only by `service_role`.
- **Every string goes through next-intl** with en and ar parity; layouts use logical CSS only.
- **Before each commit:** `npm run check` and `npx supabase test db`. UI tasks also run `npm run e2e` with local `NEXT_PUBLIC_SUPABASE_*` overrides (`.env.local` points at the hosted project).

## Review Focus

1. **A limit enforced only in the browser, or bypassed by another path.** Test: Task 1 pgTAP: an editor calling `start_run`, `create_client` and `invite_member` at the limit gets the right code; a direct insert as a signed-in user is refused too.
2. **A run counted twice, never refunded, or refunded after it did real work.** Test: Task 1 pgTAP: refund when failed or cancelled with no completed specialist; no refund when one completed; blocked and needs-revision runs count.
3. **The migration locks out the agencies you already have.** Test: Task 1 pgTAP: an agency existing before the migration is on `pilot`; a new one is on `trial`.
4. **A notification or email reaches someone else, or an email is sent twice.** Test: Task 3 pgTAP and Task 8 unit: only the creator gets one; another user reads none; a sent email is never claimed again; an email whose send fails is retried at most 3 times.
5. **The admin pages leak client data.** Test: Task 2 pgTAP: the statistics and agency list return only names, counts, statuses, costs and error codes; non-admins are refused.

---

### Task 1: Plans, entitlements, limits, refunds and concurrency

**Files:**
- Create: `supabase/migrations/20261124000100_plans.sql`, `supabase/tests/080-plans.test.sql`
- Modify: `supabase/tests/010-schema.test.sql` (table count), `supabase/tests/070-worker-queue.test.sql` (grant `pilot` to its fixture agencies), `src/lib/supabase/database.types.ts` (regenerate)

**Interfaces:**
- **Tables:** `plans` and `agency_plan_grants` as in spec 4.1. `plans` is selectable by `authenticated`; `agency_plan_grants` by `is_platform_admin()` only. No direct writes.
- **`runs.counts_toward_usage boolean not null default true`.**
- **`private.agency_entitlements(_agency uuid) returns table (plan_key text, source text, runs_limit int, clients_limit int, seats_limit int, concurrent_limit int, period_start timestamptz, period_end timestamptz, trial_ends_at timestamptz, runs_used int, clients_used int, seats_used int)`:**
  - `source` is `grant`, `trial` or `none` (trial over, no grant). With `none`, `runs_limit` is 0 and the other limits are the trial's.
  - Paid plans use the current calendar month (UTC) as the period. The trial uses the agency's creation up to `trial_days` later.
  - `runs_used` counts `runs` with `counts_toward_usage` created in the period.
  - `clients_used` counts clients. `seats_used` is members plus pending invitations (not accepted, revoked or expired).
- **`public.agency_entitlements(_agency uuid)`:** the same, for members of the agency (`GP:not_allowed` otherwise).
- **`private.agency_concurrency(_agency uuid) returns int`:** the plan's `concurrent_runs`.
- **Triggers (before insert; skipped when `auth.uid()` is null):**
  - `runs`: `GP:trial_ended` when source is `none`, else `GP:limit_runs` when `runs_used >= runs_limit`.
  - `clients`: `GP:limit_clients` when `clients_used >= clients_limit`.
  - `invitations`: `GP:limit_seats` when `seats_used >= seats_limit`.
- **Refund trigger (before update on `runs`):** when status becomes `failed` or `cancelled` and no step with key like `spec:%` is `completed`, set `counts_toward_usage = false`.
- **`worker_claim_run`** uses `private.agency_concurrency(r.agency_id)` instead of 2.
- **Backfill:** every agency existing at migration time gets a `pilot` grant (no end), reason "Existing agency before plans".

- [ ] **Step 1: Write the failing test** `080-plans.test.sql` (fixture shape of `060`: ownerA with an agency created as postgres, strategist, viewer, a second agency B). Assertions (all as signed-in users unless stated):

```sql
seeded plans: 4 keys with the Global Constraints numbers; as an agency user, plans are readable and agency_plan_grants is not
a new agency (after the migration) is on trial: source 'trial', limits 3/5/5/1, trial_ends_at = created_at + 14 days
as postgres: grant pilot to agency A -> entitlements source 'grant', plan 'pilot'; revoked grant -> back to trial; grant with ends_at in the past -> trial
trial: start_run x3 live; 4th -> GP:limit_runs; after setting the agency's created_at 15 days back -> GP:trial_ended
paid plan counts the month only: with a starter grant, runs dated last month do not count; 30 this month -> 31st GP:limit_runs
refund: a run cancelled with no completed specialist -> counts_toward_usage false and a new run can start; a run failed after a completed spec:strategy step keeps counting; a blocked run keeps counting
clients: with the starter grant, 5 clients live, 6th create_client -> GP:limit_clients; a direct insert into clients as postgres (no uid) is not limited
seats: starter (3 seats): owner + 1 member + 1 pending invite = 3 -> invite_member -> GP:limit_seats; revoking the invite frees the seat; an expired invite does not count
agency_entitlements: a member reads it; another agency's owner -> GP:not_allowed; counts match
concurrency: private.agency_concurrency follows the plan (trial 1, pilot 2) and worker_claim_run leases only that many runs of one agency
every new function is refused to anon
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL (relation `plans` does not exist).
- [ ] **Step 3: Write the migration.** Update `070` to insert `pilot` grants for its three agencies so its 2-per-agency assertions stand, and `010`'s table count (+2).
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`, then `npm run db:types`. Expected: PASS.
- [ ] **Step 5: Run** `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit:** `feat(db): plans, entitlements, limits, refunds and plan-based concurrency`.

---

### Task 2: Admin plans, grants, agency list and statistics

**Files:**
- Create: `supabase/migrations/20261124000200_admin_plans.sql`, `supabase/tests/090-admin-plans.test.sql`
- Modify: `src/lib/supabase/database.types.ts`

**Interfaces** (platform admins only; audited as `plan.saved`, `plan.granted`, `plan.revoked`):
- `admin_save_plan(_key text, _name_en text, _name_ar text, _runs int, _clients int, _seats int, _concurrent int, _active boolean) returns void`: updates an existing plan; unknown key is `GP:not_found`; values must be at least 1 (`GP:invalid_input`). The `trial` plan keeps its `trial_days`.
- `admin_grant_plan(_agency uuid, _plan text, _reason text, _ends_at timestamptz) returns uuid`: the plan must exist and be active; the reason is required (1 to 500 characters); `_ends_at` must be in the future when given.
- `admin_revoke_grant(_grant uuid) returns void`.
- `admin_list_agencies() returns table (agency_id uuid, name text, created_at timestamptz, plan_key text, source text, runs_used int, runs_limit int, clients_used int, seats_used int)`.
- `admin_run_stats(_days int) returns jsonb`: `_days` is 7, 30 or 90 (else `GP:invalid_input`). Keys: `runs_by_status` (object), `qa_verdicts` (object), `runs_total`, `failed_rate`, `cost_total`, `cost_by_model` (array of `{model, cost, calls}`), `cost_by_agency` (array of `{agency, cost, runs}`, top 10), `avg_cost_per_run`. Only names, counts, statuses, costs and error codes.

- [ ] **Step 1: Write the failing test** `090-admin-plans.test.sql`:

```sql
as an agency owner: each admin_* function -> GP:not_allowed; anon -> 42501
as padmin: admin_save_plan updates starter; runs 0 -> GP:invalid_input; unknown key -> GP:not_found
admin_grant_plan: unknown plan, inactive plan, empty reason, past ends_at -> GP:invalid_input; valid -> uuid and the agency's entitlements follow it
admin_revoke_grant: the agency falls back to trial
audit_events has plan.saved, plan.granted and plan.revoked
admin_list_agencies: one row per agency with the plan and usage; an agency owner calling it -> GP:not_allowed
admin_run_stats(30): counts by status match the fixture; cost sums match ai_calls; _days = 5 -> GP:invalid_input
admin_run_stats output contains no client names, brief, narrative or file text (assert the keys and that jsonb::text does not contain the fixture's brief and client name)
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`, `npm run db:types`, `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(db): admin plans, grants and platform statistics`.

---

### Task 3: Notifications

**Files:**
- Create: `supabase/migrations/20261124000300_notifications.sql`, `supabase/tests/100-notifications.test.sql`
- Modify: `supabase/tests/010-schema.test.sql` (table count), `src/lib/supabase/database.types.ts`

**Interfaces:**
- **`notifications`** (`id uuid pk`, `user_id`, `agency_id`, `client_id`, `run_id` (cascade), `kind text check in ('run_waiting','run_completed','run_needs_revision','run_blocked','run_failed','run_cancelled')`, `created_at`, `read_at`, `email_sent_at`, `email_attempts int default 0`, `email_last_attempt_at`). Select policy: `user_id = auth.uid()`. No direct writes.
- **Trigger (after update of status on `runs`):** one row for `created_by` when status becomes `waiting_for_input`, `completed`, `needs_revision`, `blocked`, `failed`, or `cancelled` with `error_code = 'no_answer'`. Nothing for a user's own cancel, and nothing when `created_by` is null.
- **`mark_notifications_read(_ids uuid[]) returns void`** (authenticated; `null` marks all of the caller's unread; only the caller's own rows change).
- **Worker RPCs** (service role only):
  - `worker_claim_notification_emails(_limit int) returns table (id uuid, to_email text, locale text, kind text, run_id uuid, agency_id uuid, client_name text, type_name_en text, type_name_ar text, run_status text)`: rows with `email_sent_at` null, `email_attempts < 3`, `created_at > now() - interval '2 days'`, and `email_last_attempt_at` null or older than one minute; sets `email_last_attempt_at = now()` and increments `email_attempts`. `locale` comes from `user_preferences` (default `en`).
  - `worker_mark_notification_emailed(_id uuid) returns void`.

- [ ] **Step 1: Write the failing test** `100-notifications.test.sql`:

```sql
a run created by strat1 that goes waiting_for_input, completed, needs_revision, blocked, failed -> one notification each, for strat1 only
a user cancel (error_code null) -> none; cancelled with no_answer -> run_cancelled
created_by null -> none
as strat1: reads own; as strat2, viewer, owner of another agency: reads none; direct insert/update/delete -> 42501
mark_notifications_read(array[id]) marks only own; calling with another user's id changes nothing; null marks all own
authenticated cannot execute the worker_* functions (42501)
service: claim returns the row once with to_email and locale; an immediate second claim returns none (spacing); after setting email_last_attempt_at 2 minutes back it returns again as attempt 2; after 3 attempts never; marked emailed is never returned; a notification older than 2 days is never returned
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`, `npm run db:types`, `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(db): run notifications and email queue`.

---

### Task 4: Limit errors, plan and usage page

**Files:**
- Create: `src/lib/plans/queries.ts` (`getEntitlements(agencyId)`), `src/components/plans/usage-card.tsx`, `tests/unit/limit-errors.test.ts`
- Modify: `src/lib/errors.ts`, `messages/en.json`, `messages/ar.json`, `src/app/[locale]/app/[agencyId]/billing/page.tsx` (becomes "Plan and usage"), `src/components/app-shell/sidebar.tsx` (`billing` available), `e2e/shell.spec.ts`, README rule 10's code list

**Interfaces:**
- `ErrorCode` and `toErrorCode` gain `limit_runs`, `trial_ended`, `limit_clients`, `limit_seats`. `errors.*` messages for each, in both languages; the text names what ran out and says to contact the platform owner to change the plan.
- `getEntitlements(agencyId): Promise<Entitlements | null>` calls `agency_entitlements`.
- The billing page shows: plan name, source (trial with days left, or granted until a date), a usage bar per limit (runs this period, clients, seats) and the contact text. Visible to every member.

- [ ] **Step 1: Write the failing tests:** `limit-errors.test.ts`: `toErrorCode({ message: "GP:limit_runs" })` is `limit_runs` (and the other three); every code has en and ar messages (the existing messages test also covers parity). Run `npx vitest run tests/unit/limit-errors.test.ts`. Expected: FAIL.
- [ ] **Step 2: Implement.** Move the "coming soon" assertions in `e2e/shell.spec.ts` from `nav-runs` to `nav-deliverables`.
- [ ] **Step 3: e2e test** (`e2e/plans.spec.ts`): `test("a trial agency sees its plan and usage, and the fourth run shows the trial message")`: create an agency and a client, start runs through the dialog until the 4th is refused (3 on the trial), and see the "limit" message in the dialog; the Plan and usage page shows `3 / 3` runs. Run with local env overrides. Expected after implementing: PASS.
- [ ] **Step 4: Run** `npm run check`, `npx supabase test db`, the full `npm run e2e`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: limit messages and the plan and usage page`.

---

### Task 5: Runs page

**Files:**
- Create: `src/app/[locale]/app/[agencyId]/runs/page.tsx` (replaces the placeholder), `src/components/runs/runs-table.tsx`, `src/components/runs/runs-filters.tsx`, `tests/unit/runs-filters.test.ts`, `e2e/runs-list.spec.ts`
- Modify: `src/lib/runs/queries.ts` (`listRuns`), `src/components/app-shell/sidebar.tsx` (`runs` available), `messages/*.json`

**Interfaces:**
- `parseRunFilters(searchParams): { status: RunStatus | null; clientId: string | null; typeKey: string | null; page: number }`: invalid values are dropped; `page` is at least 1.
- `listRuns(agencyId, filters): Promise<{ rows: RunListRow[]; total: number; pageSize: 25 }>`: RLS decides visibility; newest first. `RunListRow` has id, client name, type, language, status, cost, created, finished.
- The page shows the table (each row links to the run), filters as links or a small form using search parameters, previous and next page links, and an empty state.

- [ ] **Step 1: Write the failing tests:** `runs-filters.test.ts`: valid values pass; an unknown status, a non-uuid client and `page=0` or `page=abc` are dropped or become 1. Run `npx vitest run tests/unit/runs-filters.test.ts`. Expected: FAIL.
- [ ] **Step 2: e2e** `runs-list.spec.ts`: `test("the Runs page lists runs, filters by status and shows nothing to a user without access")`: an owner starts two runs and cancels one; the page lists both; the "cancelled" filter lists one; a viewer not assigned to the client sees an empty state.
- [ ] **Step 3: Implement.** Run the unit test, `npm run check`, the full e2e. Expected: PASS.
- [ ] **Step 4: Commit:** `feat(runs): the Runs page with filters`.

---

### Task 6: The bell

**Files:**
- Create: `src/lib/notifications/queries.ts`, `src/lib/notifications/actions.ts` (`markNotificationsReadAction`), `src/components/app-shell/notification-bell.tsx`, `e2e/notifications.spec.ts`
- Modify: `src/components/app-shell/sidebar.tsx` and `src/app/[locale]/app/[agencyId]/layout.tsx` (pass the unread count and latest items), `messages/*.json`

**Interfaces:**
- `listMyNotifications(): Promise<{ unread: number; items: { id; kind; runId; agencyId; clientName; typeName; createdAt; read: boolean }[] }>`: the 10 latest of the signed-in user.
- The bell shows a count badge (`99+` cap), a dropdown of the items (message by kind, relative time, link to `/app/<agency>/runs/<run>`), and "Mark all as read". It refreshes with the page.

- [ ] **Step 1: e2e** `notifications.spec.ts`: `test("the bell shows a run's result and clears when read")`: an owner starts a run, the local runner completes it, the bell shows 1 and "completed" with a link to the run, "Mark all as read" clears the badge; a second user in the same agency sees no bell items. Run: expected FAIL (no bell).
- [ ] **Step 2: Implement.** Run `npm run check`, `npx supabase test db`, the full e2e. Expected: PASS.
- [ ] **Step 3: Commit:** `feat: notification bell`.

---

### Task 7: Admin pages for plans, agencies and monitoring

**Files:**
- Create: `src/app/[locale]/admin/plans/page.tsx`, `src/app/[locale]/admin/agencies/page.tsx`, `src/app/[locale]/admin/monitoring/page.tsx`, `src/components/admin/{plans-form,agencies-table,grant-dialog,stats-view}.tsx`, `e2e/admin-plans.spec.ts`
- Modify: `src/lib/admin/queries.ts`, `src/lib/admin/actions.ts` (`savePlanAction`, `grantPlanAction`, `revokeGrantAction`), `src/lib/admin/validate.ts`, `src/app/[locale]/admin/layout.tsx` (nav), `messages/*.json`

**Interfaces:**
- `planSchema` and `grantSchema` (zod): numbers at least 1 and at most 1,000,000; reason 1 to 500 characters; optional end date in the future.
- Plans page: a card per plan with number fields, active switch, save. Agencies page: table (name, plan, source, runs used and limit, clients, seats) with a Grant dialog (plan, reason, optional end date) and a Revoke button on granted agencies. Monitoring page: period selector (7, 30, 90 days), tiles (runs, failed rate, cost, average cost), runs by status, cost by model, cost by agency.

- [ ] **Step 1: Write the failing tests:** `tests/unit/admin-plan-validate.test.ts` (the schemas: bounds, reason, past end date). Expected: FAIL.
- [ ] **Step 2: e2e** `admin-plans.spec.ts`: `test("an admin grants a plan to an agency, the agency's limits follow, and the monitoring page loads")`: as admin, grant `starter` to a fresh agency; as that agency's owner the Plan and usage page shows Starter; revoke; it shows the trial; the monitoring page shows the tiles. A non-admin gets a 404 on each admin page.
- [ ] **Step 3: Implement.** Run `npm run check`, `npx supabase test db`, the full e2e. Expected: PASS.
- [ ] **Step 4: Commit:** `feat(admin): plans, grants and monitoring pages`.

---

### Task 8: Run emails from the worker

**Files:**
- Create: `src/worker/core/notify-email.ts`, `src/worker/mail/resend.ts`, `tests/unit/worker-notify-email.test.ts`
- Modify: `src/worker/core/types.ts` (`RunStore` gains `claimNotificationEmails(limit)` and `markNotificationEmailed(id)`), `src/worker/store/supabase-store.ts`, `src/worker/core/queue-worker.ts` (a `mailer` option and an email step in `tick`), `src/worker/main.ts`, `src/worker/env.ts`, `tests/unit/worker-fake-store.ts`, `deploy/worker.env.example`

**Interfaces:**
- `buildRunEmail(job: EmailJob, siteUrl: string): { subject: string; text: string; html: string }`: english or arabic by `job.locale`; subject by kind (finished, needs your input, needs revision, blocked, failed, cancelled); body names the client and the deliverable and links to `<siteUrl>/<locale>/app/<agency>/runs/<run>`. All values are HTML-escaped. Arabic html gets `dir="rtl"`.
- `createResendMailer({ apiKey, from }): (m: { to; subject; text; html }) => Promise<boolean>` (true when Resend accepts).
- `readMailEnv(source): { apiKey; from; siteUrl } | null`: null unless all three of `RESEND_API_KEY`, `EMAIL_FROM` and `SITE_URL` are set. Only `src/worker/env.ts` reads them.
- In `tick`, when a mailer is configured, claim up to 5 emails; for each, build and send; mark emailed only when the send returns true. Without a mailer, nothing is claimed (attempts are not used up).

- [ ] **Step 1: Write the failing tests** `worker-notify-email.test.ts`:
  - `it("builds an English email with the client, deliverable and a link to the run")`
  - `it("builds an Arabic email, right to left, in Arabic")`
  - `it("escapes client names in the html")`: a client named `<script>` never appears raw.
  - `it("sends a claimed email and marks it sent")`, `it("does not mark it sent when the send fails, and the next claim retries it")`, `it("sends nothing and claims nothing when no mailer is configured")`.
  - `it("readMailEnv needs all three settings")`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/worker-notify-email.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the three settings to `deploy/worker.env.example`.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS. Then run the worker against the local stack with a fake mailer: complete a run with the local runner, start `npm run worker:local` with Resend settings unset, and confirm no email is claimed (`email_attempts` stays 0).
- [ ] **Step 5: Commit:** `feat(worker): send run emails`.

---

### Task 9: Docs and milestone check

**Files:**
- Modify: `README.md` (scripts unchanged; rule 10 codes done in Task 4; a "Plans, limits and run emails" paragraph in "Hosted setup" and "Production on a VPS": Resend domain, the three worker settings, granting plans), `docs/superpowers/specs/2026-11-22-m3-agent-engine-design.md` (note 3c shipped)

- [ ] **Step 1: Milestone check:** `npm run check`, `npx supabase db reset && npx supabase test db`, the full `npm run e2e` (local overrides), `docker build` from a clean tree. All must PASS.
- [ ] **Step 2: Commit:** `docs: plans, limits and run emails`.

**After merge (owner and controller):**
1. The migrations go to the hosted database (the pipeline's migrate step, or `npx supabase db push --remote`). Existing agencies become `pilot`.
2. Add `RESEND_API_KEY`, `EMAIL_FROM` and `SITE_URL=https://ai.growpin.co` to `/opt/growpin/worker.env`, then `docker compose up -d --force-recreate worker`.
3. Live check: start a run and watch the bell and the email; grant a plan from the admin Agencies page.

---

## Out of scope

- Checkout, prices, invoices, proration (M6).
- Email preferences, notification digests, push.
- "Retry failed step" and a user-requested revision.
- Report page, charts, editing, sharing and PDF (M4, M5).
