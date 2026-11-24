---
name: ship
description: Finish a piece of GrowPin work. Use whenever a task on a branch is done and verified, or when the user says "merge and push". Runs the project's checks, merges the branch into main, pushes it to GitHub (which deploys to the VPS), and cleans up.
---

# Ship finished work

The owner has asked that finished work is merged into `main` and pushed without waiting to be told
each time. Use this skill at the end of every piece of work. Do not use it for work that is not done
or not verified.

## 1. Verify first (all must pass)

Run from the repo root, on the work branch (never start on `main`; branch first).

1. Make sure no leftover website is running on port 3000 (a stray server without the e2e settings
   makes e2e tests fail). On Windows: find the process listening on 3000 and stop it.
2. Set the local test environment: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` from
   `npx supabase status -o env` (local stack), and `NEXT_PUBLIC_SITE_URL=http://localhost:3000`.
3. `npm run check` (types, lint with zero warnings, unit tests).
4. If anything under `supabase/` changed: `npx supabase db reset --local`, then `npx supabase test db`.
5. If any page, component, action or e2e file changed: `npx playwright test` (the whole suite).
   A test that passes alone but fails only in the full run is a real finding: look at it, do not
   just re-run until green. Say so in the report if a failure was judged to be a timing flake.
6. If the Dockerfile or `deploy/` changed, build the image once (`docker build`) and say so.

If any step fails, stop, fix the cause, and run the failed step again. Do not merge on red.

## 2. Commit

- The work must be committed on its branch with a message that says what and why.
- Commit messages end with the attribution line given in the session (Co-Authored-By).
- Never commit secrets (`.env*`, `deploy/*.env`, keys). Check `git status` for strays first
  (temporary scripts, screenshots, `eval/out`, `adv.tmp.txt`).

## 3. Merge and push

```
git checkout main
git merge <branch>        # fast-forward or a clean merge; stop and report on any conflict
git push origin main      # never force-push
git branch -d <branch>
```

Pushing `main` runs the GitHub Actions pipeline: tests, build, deploy to the VPS. Say so in the
report, and say that the pipeline result was not checked unless it was.

## 4. Migrations: ask, do not assume

New files in `supabase/migrations/` change the live production database, which is not undone by a
revert. If there are pending migrations (`npx supabase db push --remote --dry-run` lists them),
tell the owner which ones and what they do, and ask whether to push them. When the owner has said
"push the migrations" (or "merge and push, then push the migrations") in the current request, do it,
and do it **before** pushing `main`, so the new code never runs ahead of its tables:

```
npx supabase db push --remote --yes
```

## 5. Report

Keep it short: the commit now on `main`, whether migrations were applied, that the deploy pipeline
is running, and what the owner can look at once it is green (one or two concrete things to try on
`https://ai.growpin.co`). Name anything still owed by the owner.

## Never

- Force-push, rewrite published history, or push to any branch but `main` without being asked.
- Push migrations without the owner saying so for this change.
- Skip or weaken a failing check to get green.
