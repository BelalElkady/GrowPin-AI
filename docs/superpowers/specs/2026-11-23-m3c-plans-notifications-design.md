# Milestone 3c: Plans, Limits, Notifications and Run History, Design

Status: written 2026-11-23 on the owner's instruction to proceed with sensible defaults; the owner has not reviewed it, so every decision below is a call to change if wrong. Parent specs: `2026-11-16-growpin-saas-design.md` (7.9, 7.10, 8) and `2026-11-22-m3-agent-engine-design.md` (5.8, 5.9). README architecture rules apply.

## 1. Intent

Runs work end to end on the VPS. 3c adds what lets real pilot agencies use them safely before payments (M6):
- see every run in one place;
- be told when a run finishes or needs an answer;
- plans with limits (runs, clients, seats, concurrent runs), enforced on the server, with a clear message at a limit;
- the platform owner can grant any plan by hand, and can see how the platform is doing.

## 2. Goals, non-goals, anti-goals

**Goals:** Runs page with filters; in-app bell and email on run events; plans, usage counting and refunds; server-side limits; manual plan grants; plan-based concurrency; a metadata-only monitoring page; a "Plan and usage" page for agencies.

**Non-goals:** checkout, prices, payment, invoices (M6); report page and sharing (M4, M5); "retry failed step" and user-requested revision (later); email preferences and digests of notifications.

**Anti-goals:** a limit that fails silently, or only in the browser; a run counted twice or never refunded; a platform admin reading client data through the monitoring page (rule 7); a notification or email reaching someone who is not the run's creator; an email sent twice; existing pilot agencies suddenly locked out by the migration.

## 3. Approaches considered

- **Where limits are enforced.** (A) Rewrite each RPC (`start_run`, `create_client`, `invite_member`) to check. (B) Before-insert triggers on `runs`, `clients` and `invitations` that raise a `GP:` error. **Chosen: B.** One place per limit, can't be bypassed by a new code path, and the existing RPCs stay untouched. Inserts made without a signed-in user (migrations, test fixtures, the worker) are not limited.
- **Usage counting.** (A) A counter table updated on start and refund. (B) Count `runs` rows flagged `counts_toward_usage`. **Chosen: B.** Cannot drift from the runs themselves; refund is flipping the flag.
- **Notifications.** (A) The worker writes them. (B) A database trigger on the run's status change writes the notification in the same transaction. **Chosen: B.** Atomic, and works for every way a status can change. The worker only sends the emails.

## 4. Design

### 4.1 Plans, grants and the effective plan
- `plans` (key, names en/ar, `runs_per_month`, `active_clients`, `seats`, `concurrent_runs`, `trial_days`, `active`, `sort_order`), readable by every signed-in user (no secrets). Seeded: **trial** (3 runs in total, 5 clients, 5 seats, 1 concurrent, 14 days), **starter** (30 runs/month, 5 clients, 3 seats, 1 concurrent), **agency** (150, 25, 10, 2) and **pilot** (1000, 100, 50, 2). Prices are not stored (M6).
- `agency_plan_grants` (agency, plan, granted_by, reason, starts_at, ends_at, revoked_at). Readable by platform admins only.
- **Effective plan of an agency:** the latest non-revoked grant in force; otherwise the **trial** from the agency's creation, for `trial_days`; once the trial is over with no grant, runs are refused (`trial_ended`) while clients and seats keep the trial's numbers, so nothing already created is orphaned.
- **Existing agencies** get a `pilot` grant (no end) in the migration, with the reason "Existing agency before plans".
- `agency_entitlements(_agency)` (members): plan, source (grant, trial, none), the four limits, the period, and usage (runs, clients, seats), for the usage page.

### 4.2 Counting and limits
- A run counts when it starts (`runs.counts_toward_usage`, default true). It is **refunded** (set false) when it becomes `failed` or `cancelled` while no specialist step has completed. Blocked and needs-revision runs count. Retries and the automatic revision are free (they are not runs).
- Paid plans count runs started in the current calendar month (UTC). The trial counts all runs since the agency was created.
- Before-insert triggers raise `GP:limit_runs`, `GP:trial_ended`, `GP:limit_clients` or `GP:limit_seats`. Seats are members plus pending (not expired, not revoked, not accepted) invitations.
- The worker's per-agency limit comes from the plan (`concurrent_runs`) instead of the fixed 2.

### 4.3 Notifications
- `notifications` (user, agency, client, run, kind, created_at, read_at, email_sent_at, email_attempts, email_last_attempt_at); the user reads and marks their own only.
- A trigger on `runs` writes one for the run's creator when the status becomes `waiting_for_input`, `completed`, `needs_revision`, `blocked`, `failed`, or `cancelled` with `no_answer`. A user's own cancel does not notify.
- **Email:** the worker sends the email through Resend when `RESEND_API_KEY`, `EMAIL_FROM` and `SITE_URL` are set in `worker.env`, in the user's language (en or ar, from their preferences), with a link to the run. At most 3 attempts, one minute apart, none after 2 days; an email is marked sent once, after Resend accepts it. Without those settings, nothing is sent and attempts are not used up.

### 4.4 Interface
- **Runs page** (`/app/<agency>/runs`): table of the agency's runs the user can see (RLS), newest first, filters for status, client and type, 25 per page.
- **Bell** in the app header: unread count, the 10 latest, mark all read, each item links to its run.
- **Plan and usage** (the existing Billing page): plan name, trial days left, runs, clients and seats used against limits, and "contact us to change your plan" text; no payment.
- **Limit messages:** the start-run dialog, new-client form and invite dialog show the specific message from the error code.
- **Admin:** Plans (edit allowances), Agencies (list with plan and usage; grant or revoke a plan with a reason and optional end date; audited), Monitoring (runs by status and QA verdict, failure rate, cost per agency, model and run over the last 7, 30 or 90 days). All metadata only (names, counts, statuses, costs, error codes), never client data or outputs.

## 5. Tests

pgTAP: effective plan (grant, trial, expired trial, revoked, ended), each limit raises its code and a fixture insert without a user does not, refund rules, concurrency from the plan, grants and plans admin-only, notifications created for the right statuses and only for the creator, users read only their own, email claims (attempts, spacing, mark sent). Unit: email building and sending, worker email loop, runs filters, limit error mapping, message parity. e2e: runs list with filters, bell, plan page, a limit message, admin plans/grants.

## 6. Needed from the owner

Resend: the sending domain verified (growpin.co), and `RESEND_API_KEY`, `EMAIL_FROM` and `SITE_URL=https://ai.growpin.co` added to `worker.env` for run emails. Arabic wording of notices reviewed before launch.

## 7. Calls made without the owner (change if wrong)

- Plan numbers above (trial 3 runs/5 clients/5 seats/14 days; starter and agency from the spec's examples; pilot generous).
- Existing agencies become pilot; new agencies start on the trial.
- Trial runs are 3 in total, not per month.
- Only the run's creator is notified; no email preferences yet.
- Usage is counted from `runs`, not a separate counters table.
- Limits are not applied to inserts without a signed-in user.
- Upgrading means contacting the owner until checkout exists (M6).
