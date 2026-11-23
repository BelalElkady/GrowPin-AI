# Load test

`npm run load:test` creates throwaway agencies on the **local** stack (it refuses any other
database), runs the real background queue, and then loads the website with signed-in users and the
public share page. It exits with an error if any request fails or a route's 95th percentile is over
`LOAD_MAX_P95_MS` (default 2000).

```
npx supabase start                         # local database
npm run build && npm run start             # the website on :3000, in another terminal
# set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status`) and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run load:test
```

Settings: `LOAD_USERS` (20), `LOAD_RUNS_EACH` (3), `LOAD_CONCURRENCY` (20), `LOAD_SECONDS` (20),
`LOAD_RUN_CONCURRENCY` (4), `LOAD_MAX_P95_MS` (2000), `LOAD_BASE_URL` (http://localhost:3000).

## What it measures

1. **Queue.** 20 agencies start 3 runs each (60 runs, English and Arabic) with the fake model. The
   worker takes 4 at a time, as in production. Checked: every run completes, none is lost or run
   twice, per-agency limits and leases hold under contention. The fake model answers instantly, so
   this tests the database queue and the worker logic, not model speed.
2. **Pages.** 20 requests at a time for 20 seconds across the signed-in pages (home, clients, client,
   runs, run, report, plan and usage), the sign-in page, the health check and the public share page.

## Result on the builder's laptop (24 November 2026)

Production build, one website process, local Supabase in Docker, Windows 11. Numbers show relative
cost and that nothing breaks; the VPS will differ, so repeat the run there (against a staging
database) before launch and compare.

| | |
|---|---|
| Queue | 60 of 60 runs completed in 11.4 s (5.3 runs/s); no failures |
| Pages | about 20 requests per second with 20 at a time; **0 errors in 398 requests** |
| Signed-in pages | p50 0.96 to 1.1 s, p95 1.1 to 1.5 s, p99 up to 1.6 s |
| Public share page | p50 0.8 s, p95 0.9 s |
| Health check | p50 0.16 s while the site was busy |

## How to read it

- A signed-in page costs roughly 50 ms of server time (several database calls each), so one website
  process serves about 20 pages per second on this machine, and waits grow once requests arrive
  faster than that. For an agency product with tens of agencies and a few people each, that is far
  more than needed. If it ever is not, the first remedy is a second `web` container behind Caddy; the
  app keeps no state in memory.
- Real runs are limited by the AI provider, not by the queue: a run takes minutes, and the worker
  handles 4 at once (`WORKER_RUN_CONCURRENCY`) with 2 per agency by plan.
- Before launch, repeat on the VPS with the settings above (and `LOAD_USERS=50`) against a staging
  Supabase project, never production: the test creates users, agencies and runs.
