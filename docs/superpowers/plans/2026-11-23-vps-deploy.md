# VPS Deployment and Own Worker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GrowPin runs on one VPS: a website container, a worker container that replaces Trigger.dev, and Caddy for HTTPS. Every push to `main` is tested, built into one Docker image, pushed to GHCR and deployed over SSH.

**Architecture:**
- The database is the job queue. New lease columns and `worker_*` RPCs let one worker process claim runs and digests safely.
- The worker (`src/worker/main.ts`, bundled to `worker.mjs`) drives runs with the existing `advanceRun`. It releases a run instead of sleeping on "retry later" or "waiting".
- Trigger.dev and its wait tokens are removed. User actions only change the database.
- A production flag baked into the image disables every test-only switch.

**Tech Stack:**
- The existing stack.
- Docker (multi-stage, Next.js `output: "standalone"`), esbuild for the worker bundle, Docker Compose, Caddy 2.
- GitHub Actions: `docker/build-push-action`, the Supabase CLI and `actionlint`.

**Spec:** `docs/superpowers/specs/2026-11-23-vps-deploy-design.md`. The M3 spec and the M3b plan still apply for the run workflow's guarantees.

## Global Constraints

- **README rules 1 to 16 hold, with these amendments (Task 7 writes them into the README):**
  - Rule 6: the service-role key exists in production only in `worker.env` on the VPS.
  - Rules 14 and 15: test switches are also ignored when `GROWPIN_PRODUCTION` is set.
  - Rule 17 becomes: "Background work goes through the database queue to the worker process (`src/worker/main.ts`). The local runner refuses non-local databases."
- **Run guarantees are unchanged:**
  - At most 3 attempts per step.
  - A completed step is never re-run or re-billed.
  - The completion guard stays in force.
  - The clarification wait is 7 days, then the run is cancelled with `no_answer`.
  - At most 2 runs per agency are leased at once.
- **Queue constants:**
  - `LEASE_SECONDS = 120`, `RENEW_EVERY_MS = 30_000`, `POLL_MS = 2_000`, `RETRY_DELAY_SECONDS = 30`, `HOUSEKEEPING_EVERY_MS = 600_000`.
  - `WORKER_RUN_CONCURRENCY` defaults to 4 and `WORKER_DIGEST_CONCURRENCY` to 2.
  - A run fails with `stalled` after `MAX_PAUSES = 40` delayed releases.
  - A run fails with `worker_error` after 3 crashes, meaning passes that threw.
- **No secret is a Docker build argument.** Only `NEXT_PUBLIC_*` values are build arguments.
- **The production image sets `GROWPIN_PRODUCTION=1`** and runs as a non-root user.
- **Before each commit:** `npm run check` and `npx supabase test db` must pass. Tasks that touch app behaviour also run the full `npm run e2e` with local `NEXT_PUBLIC_SUPABASE_*` overrides.

## Review Focus

1. **Two claims at the same moment.** One run is never leased twice. With three runs of one agency queued, only 2 are leased. Test: Task 2 pgTAP. Two claims in a row return different runs, and a third claim for the same agency returns another agency's run or null.
2. **The worker crashes while holding a run.** The lease expires and the run is claimed again. Steps keep their own 10-minute stale reclaim. Test: Task 2 pgTAP (an expired lease is reclaimed) and Task 3 unit (a pass that throws releases with a delay and counts a crash).
3. **A run waiting for answers.** The worker does not hold it. Answering makes it claimable. After 7 days, housekeeping cancels it with `no_answer`. Test: Task 2 pgTAP.
4. **A production container with `AI_FAKE_TRANSPORT=1` or `WEBSITE_FETCH_ALLOW_HOSTS` set by mistake.** Both are ignored. Test: Task 1 unit. Task 5 smoke checks that the image's worker, given `AI_FAKE_TRANSPORT=1`, still calls the real provider path and fails a run with `not_configured`.
5. **The service-role key leaks into the web container or the image.** `web.env` has no such key, the Dockerfile has no secret argument, and the web bundle has no key. Test: Task 5 (`docker history` and image grep) and Task 6 (`compose.yaml` gives `worker.env` to the worker only).

---

### Task 1: Production flag for test-only switches

**Files:**
- Modify: `src/lib/ai/env.ts`, `src/lib/website/guard.ts`
- Test: `tests/unit/ai-openrouter.test.ts`, `tests/unit/guard.test.ts`

**Interfaces:**
- Produces: `isProductionHost(source = process.env): boolean`, true when `VERCEL` or `GROWPIN_PRODUCTION` is non-empty. Put it in `src/lib/env.ts`. `readAiEnv` and `allowHosts` use it.

- [ ] **Step 1: Write the failing tests:**
  - `it("ignores AI_FAKE_TRANSPORT when GROWPIN_PRODUCTION is set")`
  - `it("is ignored when GROWPIN_PRODUCTION is set")` in the `allowHosts` block
- [ ] **Step 2: Run** `npx vitest run tests/unit/ai-openrouter.test.ts tests/unit/guard.test.ts`. Expected: 2 FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same tests, then `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: production flag disables test-only switches off Vercel`.

---

### Task 2: The database queue

**Files:**
- Create: `supabase/migrations/20261123000200_worker_queue.sql`, `supabase/tests/070-worker-queue.test.sql`
- Modify: `supabase/tests/060-runs.test.sql` (the wait-token assertions), `src/lib/supabase/database.types.ts`

**Interfaces:**
- **Columns:**
  - `runs`: `lease_until timestamptz`, `not_before timestamptz`, `pauses int not null default 0`, `crashes int not null default 0`.
  - `digests`: `lease_until timestamptz`, `attempts int not null default 0`.
  - Add index `runs (status, not_before)`.
- **Removed:** `worker_set_wait` and `private.run_waits`.
- **Changed signatures:**
  - `cancel_run` and `answer_run` are dropped and recreated as `returns void`, with the same checks and audit.
  - `request_digest` also resets `attempts = 0` and `lease_until = null`.
- **New RPCs** (service role only; security definer; `set search_path = ''`; revoked from public, anon and authenticated):
  - **`worker_claim_run(_lease_seconds int) returns uuid`:**
    - First takes `pg_advisory_xact_lock(727001)`, so claims are serial.
    - Picks the oldest run with status `queued`, or `running` whose `lease_until` is null or past.
    - Requires `not_before` to be null or past.
    - Its agency must have fewer than 2 runs with `lease_until > now()`.
    - Sets `lease_until = now() + _lease_seconds` and returns the id, or null.
  - **`worker_renew_run(_run uuid, _lease_seconds int)`:** extends the lease only while it is held, meaning `lease_until > now()`.
  - **`worker_release_run(_run uuid, _delay_seconds int, _crashed boolean) returns text`:**
    - Clears `lease_until` and sets `not_before = now() + _delay_seconds` when the delay is above 0.
    - Increments `pauses` when the delay is above 0 and not crashed, or `crashes` when crashed.
    - If the run is not finished, and `pauses >= 40` or `crashes >= 3`, it sets the run `failed` with `stalled` or `worker_error` and returns that code. Otherwise it returns null.
    - `pauses` and `crashes` reset to 0 whenever the status changes. Do this in `runs_status_guard`.
  - **`worker_housekeeping() returns jsonb`:**
    - Cancels runs `waiting_for_input` whose `updated_at < now() - interval '7 days'`, with `no_answer` and `finished_at`.
    - Fails digests that are `pending` with `attempts >= 3` and an expired or null lease, with `worker_error`.
    - Returns `{ "expired_runs": n, "failed_digests": m }`.
  - **`worker_claim_digest(_lease_seconds int) returns table(digest_id uuid, attempt int)`:**
    - Takes the advisory lock, then picks the oldest `pending` digest with `attempts < 3` and a null or past lease.
    - Sets the lease, increments `attempts` and returns it.
  - **`worker_release_digest(_digest uuid)`:** clears the lease.

- [ ] **Step 1: Write the failing test** `070-worker-queue.test.sql`. Use the `060` fixture shape: agencies A and B, three runs for A and one for B, all inserted as postgres. Key assertions:

```sql
service: claim -> A's oldest run; claim -> A's second; claim -> B's run (A is at 2 leased); claim -> null
service: release(A1, 30, false) -> null; A1.not_before > now(); A1.pauses = 1; claim -> A3 (A1 is delayed)
service: release(A1, 0, false) after setting not_before past -> claim returns A1 again
postgres: set A2.lease_until = now() - 1s -> service claim returns A2 (expired lease is reclaimed)
service: renew on an expired lease changes nothing; renew on a held lease extends it
service: 40 delayed releases -> returns 'stalled', run failed/stalled; 3 crashed releases on another -> 'worker_error'
status change resets pauses and crashes (set waiting via worker_update_run, check both are 0)
waiting run: not claimable; answer_run (as an editor) -> claimable
housekeeping: a waiting run with updated_at 8 days ago -> cancelled/no_answer; one 6 days ago untouched
digests: claim -> attempt 1; claim again -> null (leased); expired lease -> attempt 2; at attempts 3 with expired lease -> housekeeping fails it with worker_error; request_digest resets attempts to 0
as authenticated: every new worker RPC -> 42501
answer_run and cancel_run return void (select answer_run(...) is null)
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL (the functions do not exist).
- [ ] **Step 3: Write the migration.** Update `060` where it asserted the wait token or used `worker_set_wait`: answering now returns null, and the `run_waits` assertions are removed.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: PASS. Then run `npm run db:types`.
- [ ] **Step 5: Remove the token plumbing the new types no longer allow,** then run `npm run check`. Expected: PASS.
  - `setWait` from `RunStore`, `supabase-store.ts` and the fake store.
  - In `src/worker/tasks/run-deliverable.ts`, `waitForAnswers` returns `"answered"` when `answers` is set, else `"pending"`. Task 4 deletes the file.
  - In `cancelRunAction` and `answerRunAction`, no token or `completeWait`.
- [ ] **Step 6: Commit:** `feat(db): runs and digests as a leased job queue`.

---

### Task 3: The worker process

**Files:**
- Create: `src/worker/core/queue-worker.ts`, `src/worker/main.ts`, `tests/unit/worker-queue.test.ts`
- Modify: `src/worker/core/types.ts`, `src/worker/core/limits.ts`, `src/worker/store/supabase-store.ts`, `tests/unit/worker-fake-store.ts`

**Interfaces:**
- **`RunStore` gains:**
  - `claimRun(leaseSeconds): Promise<string | null>`
  - `renewRun(runId, leaseSeconds): Promise<void>`
  - `releaseRun(runId, delaySeconds, crashed): Promise<string | null>`
  - `housekeeping(): Promise<{ expiredRuns: number; failedDigests: number }>`
  - `claimDigest(leaseSeconds): Promise<{ digestId: string; attempt: number } | null>`
  - `releaseDigest(digestId): Promise<void>`
- **The fake store** implements them with the same rules as the SQL: the 2-per-agency limit, `not_before`, pauses and crashes, and the attempt cap.
- **`createQueueWorker(deps: Omit<Deps, "waitForAnswers" | "runner">, o: { runConcurrency; digestConcurrency; leaseSeconds; renewEveryMs; retryDelaySeconds }): { tick(): Promise<void>; idle(): Promise<void>; housekeeping(): Promise<void>; stop(): Promise<void> }`:**
  - `tick` fills free slots by claiming runs and digests.
  - Each run pass calls `advanceRun` with an in-process runner (`Promise.all(executeStep)`), plus `waitForAnswers` returning `"answered"` when `answers` is set, else `"pending"`. While the pass runs, it renews the lease every `renewEveryMs`. The result maps as follows:
    - `done` and `waiting`: `releaseRun(id, 0, false)`.
    - `retry_later`: `releaseRun(id, retryDelaySeconds, false)`.
    - A throw: logs the error name only, then `releaseRun(id, retryDelaySeconds, true)`.
  - A digest pass calls `digestSource(deps, id, attempt)`, then `releaseDigest`.
  - `stop` stops claiming and waits for in-flight passes.
- **`src/worker/main.ts`:**
  - Reads `readWorkerEnv(process.env)` and the concurrency env vars.
  - Runs `tick` every `POLL_MS` and `housekeeping` every `HOUSEKEEPING_EVERY_MS`.
  - Logs one line per claimed or finished job (ids and states only).
  - On SIGTERM or SIGINT, calls `stop()` and exits 0.
- **`driveRun` and the local runner stay** for e2e.

- [ ] **Step 1: Write the failing tests:**
  - `it("claims a queued run, completes it and releases it")`
  - `it("releases with a delay when a step must be retried later, and finishes on a later tick")`
  - `it("releases a waiting run without holding it, and resumes it after answers")`
  - `it("counts a crash when a pass throws and fails the run with worker_error after three")`
  - `it("never runs more than the concurrency limit at once, and at most 2 runs per agency")`
  - `it("renews the lease while a pass runs")`: use fake timers or a short `renewEveryMs`.
  - `it("processes a pending digest and stops at three attempts")`
  - `it("stop() waits for in-flight passes and claims nothing new")`
- [ ] **Step 2: Run** `npx vitest run tests/unit/worker-queue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests and `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(worker): queue worker process`.

---

### Task 4: Remove Trigger.dev

**Files:**
- Delete: `trigger.config.ts`, `src/worker/tasks/`, `src/lib/jobs/dispatch.ts`, `tests/unit/jobs-dispatch.test.ts`
- Modify:
  - `package.json`: remove `@trigger.dev/sdk` and the `worker:dev` script; add `"worker:local": "tsx src/worker/main.ts"`.
  - `src/lib/runs/actions.ts`: start, cancel and answer no longer dispatch.
  - `src/lib/files/actions.ts`: `queueDigest` only calls `request_digest`.
  - `src/lib/errors.ts` and `messages/*.json`: remove `jobs_unavailable`.
  - `tests/unit/runs-start-action.test.ts`: the start action returns the run id and calls only `start_run`.
  - `playwright.config.ts`: remove `JOBS_DISPATCH`.
  - `.env.example`: remove the Trigger variables; document `WORKER_RUN_CONCURRENCY` and `WORKER_DIGEST_CONCURRENCY`.
  - `src/components/runs/run-detail.tsx`: the queued note stays.
- Move the local-URL test (`assertLocalUrl`) from `jobs-dispatch.test.ts` into `tests/unit/local-runner.test.ts`.

- [ ] **Step 1: Write the failing test.** Update `runs-start-action.test.ts`: `it("starts a run with start_run only")`. Expected FAIL: the action still calls `dispatchRun`.
- [ ] **Step 2: Implement the removals.** Then run `grep -rn "trigger.dev\|dispatch\|JOBS_DISPATCH\|TRIGGER_" src scripts tests e2e package.json playwright.config.ts .env.example`. Expected: no hits except the README.
- [ ] **Step 3: Run** `npm run check`, `npx supabase test db` and the full `npm run e2e` (local overrides). Expected: all PASS.
- [ ] **Step 4: Commit:** `refactor: remove Trigger.dev; user actions only write the queue`.

---

### Task 5: The Docker image

**Files:**
- Create: `Dockerfile`, `.dockerignore`, `scripts/build-worker.mjs`
- Modify: `next.config.ts` (`output: "standalone"`), `package.json` (`"build:worker": "node scripts/build-worker.mjs"`, and add `esbuild` as a dev dependency)

**Interfaces:**
- **`scripts/build-worker.mjs`:**
  - esbuild bundles `src/worker/main.ts` into `dist/worker.mjs`.
  - Options: `platform: "node"`, `target: "node22"`, `format: "esm"`, `bundle: true`, and tsconfig paths.
  - Add a banner that creates `require` through `createRequire(import.meta.url)`, for CommonJS dependencies.
- **The Dockerfile** has three stages:
  - **deps:** `npm ci`.
  - **build:**
    - `ARG NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=false`.
    - Run `npm run build && npm run build:worker`.
  - **run:**
    - Based on `node:22-slim`, with `ENV NODE_ENV=production GROWPIN_PRODUCTION=1 PORT=3000 HOSTNAME=0.0.0.0`.
    - Copy `.next/standalone`, `.next/static` into `.next/static`, `public/`, `dist/worker.mjs` and `messages/`.
    - Run as `USER node`, with `EXPOSE 3000` and `CMD ["node", "server.js"]`.
    - The worker is started with `node worker.mjs`.
  - Use `node:22-slim`, not alpine, because PDF parsing spawns Node with `unpdf`'s `pdfjs.mjs`, which must exist in the trace.
- **`.dockerignore`:** excludes `node_modules`, `.next`, `.env*`, `.git`, `supabase/.temp`, `test-results`, `e2e`, `docs` and `.superpowers`.

- [ ] **Step 1: Write the failing check:** `docker build -t growpin:test --build-arg NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=<local anon> --build-arg NEXT_PUBLIC_SITE_URL=http://localhost:3000 .`. Expected: FAIL (no Dockerfile).
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Smoke the web container:**
  - Run `docker run -d -p 3100:3000 growpin:test`.
  - `curl -s -o /dev/null -w "%{http_code}" http://localhost:3100/en` should print `200`.
  - `/en/sign-in` should also print `200`.
  - `docker run --rm growpin:test id -u` should not print `0`.
- [ ] **Step 4: Smoke the worker.**
  - Insert an agency, a client and a queued `custom` run into the local DB with `docker exec supabase_db_growpin psql`.
  - Run the image's worker with `SUPABASE_URL=http://host.docker.internal:55321`, the local service key, `AI_FAKE_TRANSPORT=1` and no `OPENROUTER_API_KEY`.
  - Within 20 s the run must be `failed` with `not_configured`. That proves the production flag ignored the fake.
  - Then stop the container and check it exited 0.
- [ ] **Step 5: Check for secrets.** `docker history --no-trunc growpin:test` and `grep -r "SERVICE_ROLE\|sb_secret_" .next/standalone` must show no secret. The supabase-js prefix check, which compares a key prefix, is acceptable; record it.
- [ ] **Step 6: Run** `npm run check` and `npm run e2e` (local overrides), so `next start` still works with standalone output. Expected: PASS.
- [ ] **Step 7: Commit:** `build: production Docker image with web and worker`.

---

### Task 6: VPS files

**Files:**
- Create:
  - `deploy/compose.yaml`
  - `deploy/Caddyfile`
  - `deploy/web.env.example`
  - `deploy/worker.env.example`
  - `deploy/setup-vps.sh`
  - `deploy/deploy.sh`
  - `deploy/README.md` (short operator notes)

**Interfaces:**
- **`compose.yaml`:**
  - **`web`:**
    - `image: ghcr.io/${GHCR_OWNER}/growpin:${IMAGE_TAG:-latest}`, `env_file: web.env`, `restart: unless-stopped`.
    - Health check: `node -e "fetch('http://127.0.0.1:3000/en').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`.
    - No published ports.
  - **`worker`:** same image, `command: ["node", "worker.mjs"]`, `env_file: worker.env`, `restart: unless-stopped`, `stop_grace_period: 60s`.
  - **`caddy`:** `caddy:2`, ports `80:80` and `443:443`, the Caddyfile mounted, and volumes for `/data` and `/config`.
- **`Caddyfile`:** `{$SITE_DOMAIN} { reverse_proxy web:3000 }`.
- **`web.env.example`:** `OPENROUTER_API_KEY`, `RESEND_API_KEY` and `EMAIL_FROM`. No service key.
- **`worker.env.example`:** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`, `WORKER_RUN_CONCURRENCY` and `WORKER_DIGEST_CONCURRENCY`.
- **`setup-vps.sh`** (Ubuntu 24.04, run once as root, idempotent):
  1. Install Docker Engine and the compose plugin from Docker's apt repo.
  2. Create the `deploy` user in the `docker` group.
  3. Create `/opt/growpin` owned by `deploy`.
  4. Set `ufw` to allow `OpenSSH`, 80 and 443, then enable it.
  5. Print the next steps.
- **`deploy.sh <tag>`** (run on the VPS by CI):
  1. `cd /opt/growpin`.
  2. Write `IMAGE_TAG=<tag>` to `.env`, then `docker compose pull`.
  3. `docker compose up -d --remove-orphans`.
  4. Wait up to 90 s for `web` to be healthy, and exit 1 if it is not.
  5. `docker image prune -f`.

- [ ] **Step 1: Write the failing check:** `docker compose -f deploy/compose.yaml --env-file deploy/test.env config`, using a test env with dummy values. Expected: FAIL (no file).
- [ ] **Step 2: Implement.** Then:
  - Run `bash -n deploy/setup-vps.sh deploy/deploy.sh`.
  - Run `docker run --rm -v "$PWD/deploy:/d" koalaman/shellcheck /d/setup-vps.sh /d/deploy.sh`. Expected: no errors.
- [ ] **Step 3: Check the env split.** Run the `config` command and confirm `SUPABASE_SERVICE_ROLE_KEY` appears only under `worker`.
- [ ] **Step 4: Rehearse locally.**
  - Use `IMAGE_TAG=test`, an image tagged as `ghcr.io/test/growpin:test`, `SITE_DOMAIN=localhost` and local env files that point at the local Supabase through `host.docker.internal`.
  - Run `docker compose up -d`.
  - `curl -k https://localhost/en` should print 200, and `web` should be healthy.
  - Then run `docker compose down`.
- [ ] **Step 5: Commit:** `deploy: compose, Caddy and VPS scripts`.

---

### Task 7: The pipeline and docs

**Files:**
- Create: `.github/workflows/deploy.yml`
- Modify: `README.md` (rules 6, 14, 15 and 17 amended; Vercel and Trigger.dev setup replaced by "Production on a VPS"; scripts table; folder map)

**Interfaces:**
- **Triggers:**
  - `on: push: branches: [main]`.
  - `workflow_dispatch` with an input `image_tag` (optional, for rollback).
  - `concurrency: { group: deploy-production, cancel-in-progress: false }`.
- **Jobs:**
  - **`test`:**
    1. Check out, then `setup-node` with Node 22 and an npm cache.
    2. `npm ci` and `npm run check`.
    3. `supabase/setup-cli@v1`, `supabase start`, then `npx supabase test db`.
  - **`e2e`:**
    - `needs: test`, `continue-on-error: true`.
    - Run `supabase start`, `npx playwright install --with-deps chromium`, then `npm run e2e`.
    - Pass `NEXT_PUBLIC_*` from `supabase status -o env`.
    - Upload `test-results` on failure.
  - **`build`:**
    - `needs: test`. Permissions: `packages: write`.
    - Skip it when `image_tag` is given.
    - Log in to GHCR with `GITHUB_TOKEN`.
    - Run `docker/build-push-action`:
      - Tags: `ghcr.io/${{ github.repository_owner }}/growpin:${{ github.sha }}` and `:latest`.
      - Build arguments come from secrets.
      - Cache: `cache-from/to: type=gha`.
  - **`migrate`:**
    - `needs: build`.
    - A guard step checks that `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF` are set; otherwise it prints a notice and stops.
    - When they are set: `supabase link --project-ref`, then `supabase db push`.
  - **`deploy`:**
    - `needs: [build, migrate]`. It must also run when `build` was skipped for a rollback: use `if: always() && !failure() && !cancelled()`.
    - Write `VPS_SSH_KEY` to a file, then `ssh -o StrictHostKeyChecking=accept-new $VPS_USER@$VPS_HOST "/opt/growpin/deploy.sh <tag>"`.
    - The tag is `inputs.image_tag || github.sha`.
  - **`cleanup`:**
    - `needs: deploy`.
    - `actions/delete-package-versions` with `package-name: growpin`, `package-type: container`, `min-versions-to-keep: 5`.
- **The README's "Production on a VPS" section** lists, in order:
  1. Buy the VPS and point the domain at it.
  2. `scp deploy/*` to the VPS, then run `sudo bash setup-vps.sh`.
  3. As `deploy`, copy the env examples to `web.env` and `worker.env` and fill them. Set `SITE_DOMAIN` and `GHCR_OWNER` in `/opt/growpin/.env`.
  4. Create a GitHub token with `read:packages`, then run `docker login ghcr.io` on the VPS.
  5. Add the GitHub secrets.
  6. In Supabase Auth, set the site URL and redirect URLs to the domain.
  7. Push to `main`, or run the workflow by hand.
  8. Smoke-test: sign in, start a run, check it finishes.
  9. Roll back by re-running the workflow with an older tag.
  10. Disconnect the Vercel project.

- [ ] **Step 1: Write the failing check:** `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest -color`. Expected: FAIL (no workflow), or "no workflow files".
- [ ] **Step 2: Implement** the workflow and the README.
- [ ] **Step 3: Run** `actionlint` again. Expected: no errors.
- [ ] **Step 4: Milestone check:**
  - `npm run check`, `npx supabase test db`, and the full `npm run e2e` (local overrides) must PASS.
  - Run `docker build` once more from a clean tree.
- [ ] **Step 5: Commit:** `ci: build, push and deploy to the VPS`.

**After merge (owner):** follow the README's "Production on a VPS" steps. The first push to `main` after the secrets are set deploys.

---

## Out of scope

- A staging environment.
- Several worker machines.
- Zero-downtime deploys.
- Database backups beyond Supabase's own.
- Monitoring and alerting (a later milestone may add uptime checks and log shipping).
