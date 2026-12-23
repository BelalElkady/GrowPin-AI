# Implementation plan, part 1: projects and guided setup

Spec: `docs/superpowers/specs/2026-12-23-projects-team-office-design.md`.


## What the user sees

Sign up → create the agency → straight into the first project's setup:

| Step | Required | Can be skipped |
|---|---|---|
| 1 Basics | project name, country | website |
| 2 Business | company, industry, business model, products, ideal customers | sub-industry, competitors, sales cycle, sales process |
| 3 Goals & money | currency, main goal | target (number and measure), budget, plan period |
| 4 Website & files | | website reading, documents, data exports |
| 5 Accounts | | social profile links, Instagram/Facebook connection |
| 6 Team | at least one agent besides Commercial | |
| 7 Review | shows what is missing, then **Finish** | |

- Next saves the step. Back is allowed; jumping ahead is not. Reopening an unfinished project returns to the first unfinished step.
- "I don't have this yet" stores the field as `missing` (this source label already exists), so agents see the gap.
- Step 5 says CRM and ERP connections are coming and offers file upload; it shows no buttons that do nothing.
- Step 6 groups the agents that exist today: Marketing (Strategy, Paid Media, SEO, Content & Social, Creative, CRO, Analytics), Sales (B2B Sales, CRM & Automation), and Commercial, always on. New roles appear with part 2.

## Rules

- No run can start until setup is finished. Existing clients count as finished and have the full team, so nothing they do today stops working.
- Only team agents work on a project. A deliverable whose core agents are not all on the team is shown with "Add Paid Media to the team" instead of being silently weakened. A calendar needs only Content & Social.
- A run keeps the team it started with, so later changes do not affect it or its re-runs.
- People who already own several agencies keep them, but cannot create or be made owner of another.

## Tasks

Work on a new branch `feat-projects-setup` from `origin/main` (the current branch is already merged). Write the failing tests first in each task, and commit after each one.

**0. Spec.** Save half A and this plan to `docs/superpowers/specs/2026-12-23-projects-team-office-design.md` and `docs/superpowers/plans/2026-12-23-projects-setup.md`. Read the relevant Next.js guides in `node_modules/next/dist/docs/` before writing code (AGENTS.md).

**1. Database: one owned agency** (`supabase/migrations/20261223000100_one_owned_agency.sql`)
- `create_agency` and `change_member_role` (when promoting to owner) raise `GP:agency_limit` if the person already owns another agency. Take a per-user advisory lock so two requests at once cannot both pass.
- pgTAP: second agency refused; an invited member can still create one; promotion refused; existing multi-owners untouched.

**2. Database: setup and team** (`20261223000200_project_setup.sql`)
- `clients`: `setup_completed_at timestamptz default now()`, `setup_step smallint`, `team text[]` (null = everyone). `runs`: `team text[]`.
- `create_project(_agency, _name, _website)`: like `create_client`, but leaves setup unfinished. `create_client` stays unchanged, so the old website keeps working between the migration and the deploy, and the scripts keep working too.
- `set_project_team`: active specialists only, always adds `commercial`. `save_setup_step`: only moves forward. `complete_project_setup`: checks the required facts exist and are not `missing`, and that a team is set. All three require `can_edit_client`; direct updates to these columns are blocked.
- `start_run` (start from the version in `20261208000200_calendar_options.sql`): raises `GP:setup_incomplete`, or `GP:agent_not_on_team` for requested or core agents outside the team, and copies the team to the run.
- pgTAP for each rule, including viewers, other agencies and support access. Then `npm run db:types`.

**3. Profile fields**
- `src/lib/knowledge/fields.ts`: add `currency` (required; EGP, USD, EUR, GBP, SAR, AED, KWD, QAR, BHD, OMR, JOD), `target` (measure, number, period), `plan_period` (1, 3, 6, 12 months), `social_profiles` (list of links). Make `country` required.
- `values.ts`, `drafts.ts`: validate and edit them. Money fields start in the project currency instead of always EGP.
- `gaps.ts`, `gap-counts.ts`: update for the new fields and re-check the chunk size against the 1,000-row limit. Existing clients will show currency as a gap, which is true.

**4. Worker**
- `src/worker/core/context.ts`: list optional fields marked `missing` too, and add a line telling agents to report money in the project currency. Snapshots stored before this must still render.
- `src/worker/core/run.ts`: filter `listSpecialists()` by the run's team, for both the Director's plan and `calendarPlan`.
- Unit tests in `worker-context`, `worker-plan`, `worker-run` and `calendar-start`.

**5. Wording and addresses**
- Move `src/app/[locale]/app/[agencyId]/clients/` to `projects/`. Redirect old `/clients/...` addresses in `next.config.ts`, keeping the query string, so links in sent emails still open.
- Change every hard-coded path; build them through `src/lib/clients/tabs.ts`. Update the Meta connect and callback routes.
- `messages/en.json` and `ar.json`: "Client" becomes "Project" ("مشروع") by hand, line by line. Keep "client" where it means the person who approves posts or reads a shared report.

**6. Setup screens**
- `projects/new/page.tsx` for step 1, then `projects/[clientId]/setup/page.tsx?step=...`, with new components in `src/components/projects/setup/`.
- Step order, required fields and "first unfinished step" go in `src/lib/projects/setup.ts` as plain functions with unit tests.
- Reuse `ProfileFieldRow`, `WebsitePanel`, `DocumentsPanel`, `DataFilesPanel`, `ConnectedAccounts` and `saveClientInputsAction`.
- Meta sign-in returns to where it began: add a fixed `from: "setup" | "profile"` value to the signed-in state in `src/lib/meta/oauth.ts`, and carry it through the choose-Page screen.
- An unfinished project sends editors to setup; viewers and support see a "setup in progress" note. `ClientSetup` is reduced to the first-deliverable prompt.
- After creating an agency, go to `projects/new`. Hide "Create agency" for people who own one, and redirect them away from `/new-agency`.

**7. Team on the project page**
- A Team section to view and change the agents. `StartRunDialog` offers only team agents and explains unavailable deliverables.

**8. Errors, docs and tests**
- Add `agency_limit`, `setup_incomplete` and `agent_not_on_team` to `src/lib/errors.ts`, both message files and README rule 10. Add README rules for one owned agency, setup and team.
- `e2e/helpers.ts`: `createAgency` expects the new landing page; `createClient` creates the project on screen, then finishes setup directly in the local database, so the other specs stay fast. Fix specs where one user creates two agencies.
- New `e2e/project-setup.spec.ts`: the full setup in English and Arabic; skipping; leaving and returning; no jumping ahead; a run blocked before Finish; an old `/clients/` link redirecting.

## Verification

1. Check that `.env.local` is not used against the hosted project; everything below runs on the local Supabase stack. `db reset` wipes local data.
2. `npx supabase db reset && npx supabase test db && npm run db:types && npm run check && npm run build && npm run e2e`
3. `npm run e2e:confirm`, because the page after sign-up changes.
4. By hand, in English and Arabic, dark and light, desktop and phone width: sign up → agency → full setup → run a deliverable with `npm run job:local` → check the report uses the project's currency and only team agents.
5. Open a client created before the migration: its data, reports and posts are intact and it can start a run.

Nothing is pushed or deployed without the owner's go-ahead.

## Calls made for the owner (change any of these)

- Commercial is always on the team. Everyone who can edit a project can change its team.
- Going back during setup is allowed; "one-way" means no jumping ahead.
- Plan limits on clients become limits on projects, with the same numbers.
- The half-built client assistant (branch `worktree-feat-client-assistant`) stays parked; it will need updating to the new project pages before it is merged.
