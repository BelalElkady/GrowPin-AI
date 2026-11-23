# VPS Deployment and Own Worker: Design

Status: draft for the owner's approval, 2026-11-23. README architecture rules apply, with the amendments in section 5.5.

## 1. Intent

GrowPin leaves Vercel and Trigger.dev. One VPS runs the website and a background worker. Every push to `main` is tested, built into one Docker image and deployed to the VPS automatically. Supabase stays hosted on supabase.com: it already provides sign-in, file storage and backups.

Why: the owner wants one server they control, and does not want to pay for Trigger.dev.

## 2. Goals, non-goals, anti-goals

**Goals**
- A GitHub Actions pipeline: test, build the image, push the image, push database migrations, deploy over SSH, keep a way to roll back.
- A worker process on the VPS that replaces Trigger.dev: deliverable runs and file summaries keep all their guarantees (at most 3 attempts per step, no step run twice at once, nothing billed twice, honest final status, 7-day clarification wait, at most 2 runs per agency at once).
- HTTPS with automatic certificates.

**Non-goals**
- Self-hosting Supabase.
- Several servers, autoscaling, zero-downtime blue/green deploys (a few seconds of restart is acceptable).
- Staging environment (can be added later as a second compose project).

**Anti-goals**
- The service-role key in the website's environment, in the image, or in GitHub Actions logs.
- A test-only switch (fake AI, local URL fetching) that could be active in production.
- A deploy that ships code whose tests failed.

## 3. Approaches considered

- **A. Docker image (chosen by the owner).** CI tests, builds one image with the website and the worker, pushes it to GitHub Container Registry (GHCR); the VPS pulls it and restarts with Docker Compose. Reproducible, the VPS never builds, rollback means starting the previous image tag.
- **B. Plain Node over SSH.** CI copies a build to a release folder and restarts systemd services. No registry, but Node must be maintained on the VPS and there is more custom scripting.
- **C. Build on the VPS.** Simplest, but the build competes with the live site for memory and can leave it half-updated.

## 4. Design

### 4.1 The worker (replaces Trigger.dev)

The database becomes the job queue. No queue service is added.

- **New columns** on `runs`: `lease_until timestamptz`, `not_before timestamptz`. On `digests`: `lease_until`, `attempts int default 0`.
- **New service-role RPCs** (same rules as the existing `worker_*` ones: security definer, `search_path = ''`, executable only by `service_role`):
  - `worker_claim_run(_lease_seconds int) returns uuid`. Picks one run with `for update skip locked`: status `queued`, or `running` whose lease has expired; `not_before` in the past; and fewer than 2 runs of the same agency currently leased. Sets `lease_until`. Returns null when there is nothing to do.
  - `worker_renew_run(_run uuid, _lease_seconds int)`, `worker_release_run(_run uuid, _delay_seconds int)` (clears the lease; a delay sets `not_before`, used for "retry later").
  - `worker_expire_waiting()`: cancels runs that have been `waiting_for_input` for more than 7 days, with error `no_answer`. Returns the count.
  - `worker_claim_digest(_lease_seconds int) returns uuid`: a `pending` digest whose lease has expired and with `attempts < 3`; increments `attempts`.
- **Waiting for answers:** the worker does not hold a run while it waits. `advanceRun` returns `waiting`, the run is released, and `answer_run` (which already sets the run back to `running`) makes it eligible again; the worker picks it up within seconds.
- **The worker process** (`src/worker/main.ts`, run as `node worker.mjs`): a loop that polls every 2 seconds, runs up to `WORKER_RUN_CONCURRENCY` runs (default 4) and `WORKER_DIGEST_CONCURRENCY` digests (default 2) at once, renews leases every 30 seconds while working, calls `worker_expire_waiting()` every 10 minutes, and stops cleanly on SIGTERM (finishes or releases what it holds). Each pass over a run uses `driveRun`'s logic: `retry_later` releases with a 30-second delay instead of sleeping in place.
- **Crash recovery:** a crashed worker's leases expire after 2 minutes and the runs are picked up again; a step left `running` is reclaimed after 10 minutes, as today.
- **What goes away:** `@trigger.dev/sdk`, `trigger.config.ts`, `src/worker/tasks/`, wait tokens (`private.run_waits`, `worker_set_wait`) and `JOBS_DISPATCH`. Starting, answering and cancelling no longer dispatch anything; they only change the database. `cancel_run` and `answer_run` stop returning a token.
- **The local runner** (`scripts/run-local-job.ts`) stays for e2e, driving the same code against the local database.

### 4.2 The image

- Next.js `output: "standalone"`, multi-stage Dockerfile on `node:22-alpine` (or `-slim` if a native module needs glibc), running as a non-root user.
- The worker is bundled with esbuild into one file (`worker.mjs`) in the same image. The website starts with `node server.js`, the worker with `node worker.mjs`.
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` are build arguments (they are baked into browser code). No secret is a build argument.
- The image sets `GROWPIN_PRODUCTION=1` (see 5.5).

### 4.3 The VPS

- Ubuntu 24.04, Docker Engine with the Compose plugin, a `deploy` user, firewall open only on 22, 80, 443.
- `/opt/growpin/` holds `compose.yaml`, `Caddyfile`, `web.env` and `worker.env` (mode 600). Only `worker.env` has `SUPABASE_SERVICE_ROLE_KEY`.
- Three services: `web` (the image, port 3000 on the internal network only), `worker` (the same image, worker command), `caddy` (ports 80/443, automatic Let's Encrypt certificates, reverse proxy to `web`). All `restart: unless-stopped`; `web` has a health check.
- A one-time setup script, `deploy/setup-vps.sh`, installs Docker, creates the user and folder, and configures the firewall. The compose file, Caddyfile and env templates live in `deploy/` in the repo.

### 4.4 The pipeline (`.github/workflows/deploy.yml`)

On push to `main`, and manually (with an optional image tag, for rollback):

1. **test** (blocks deploy): `npm ci`, lint, typecheck, unit tests; start the Supabase CLI stack and run `npx supabase test db`.
2. **e2e** (reported, does not block yet): Playwright against the CI Supabase stack.
3. **build**: build the image with Buildx and layer cache, push to `ghcr.io/<owner>/growpin` tagged with the commit SHA and `latest`.
4. **migrate**: `supabase db push` to the hosted project, only when the secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF` exist; otherwise skipped with a notice.
5. **deploy**: SSH to the VPS as `deploy`, set the image tag, `docker compose pull && docker compose up -d`, wait for the web health check, prune old images.
6. **cleanup**: keep only the last 5 image versions in GHCR.

Only one deploy runs at a time (a concurrency group). A failed health check fails the job; rollback is a manual run with the previous tag.

**GitHub secrets:** `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, optional `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`, optional Supabase migration secrets. The VPS logs in to GHCR once with a read-only token.

### 4.5 Rule amendments

- **Rule 6:** the service-role key may be read only in `src/worker/env.ts` and `scripts/`; in production it exists only in `worker.env` on the VPS.
- **Rules 14, 15 and 17:** test-only switches (`AI_FAKE_TRANSPORT`, `WEBSITE_FETCH_ALLOW_HOSTS`) are ignored when `GROWPIN_PRODUCTION` is set (the production image sets it) as well as when `VERCEL` is set. A unit test pins this.
- **Rule 17** becomes: background work goes through the database queue to the worker process (`src/worker/main.ts`); the local runner refuses non-local databases.

## 5. Tests

- pgTAP: claim picks eligible runs only, respects the 2-per-agency limit and `not_before`, never hands one run to two workers, expired leases are reclaimed, expiry cancels only runs waiting over 7 days, digests stop after 3 attempts, all new RPCs refused to `authenticated`.
- Unit: the worker loop against the fake store (claims, releases with delay on `retry_later`, releases on `waiting`, renews leases, stops on SIGTERM); the production-flag test.
- e2e: unchanged flows; runs driven by the local runner as now.
- Image: build locally, start `web` and `worker` against the local Supabase stack, check `/en` answers 200 and a run started in the browser completes with the fake model.
- The workflow file checked with `actionlint`.

## 6. Needed from the owner

- A VPS (2 vCPU, 4 GB RAM, 40 GB SSD, Ubuntu 24.04, EU) and a domain pointed at it.
- Run the setup script once; add the GitHub secrets; create a GHCR read-only token for the VPS; fill `web.env` and `worker.env`.
- Update Supabase Auth's site URL and redirect URLs to the new domain.

## 7. Calls made without the owner (change if wrong)

- Supabase stays hosted.
- Migrations are pushed by the pipeline only once their secrets are added.
- e2e runs in CI but does not block deploys at first.
- Caddy for HTTPS; GHCR for images; keep 5 image versions.
- Worker concurrency 4 runs and 2 digests; lease 2 minutes; poll every 2 seconds.
