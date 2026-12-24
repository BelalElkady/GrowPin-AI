# Managers do the work: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the Sales Enablement and Partnerships agents and have the Sales and Business Development Managers do that work.

**Architecture:** `departments.ts` names the managers who work themselves (`HANDS_ON`) and the retired agents. A new plan records them in `plan.handsOn`; a plan without it is an older run and keeps its old rules in the worker, the diagram and the database. The craft rules live in the managers' prompts, added by a migration.

**Tech Stack:** Next.js, TypeScript, Vitest, Supabase (Postgres, pgTAP), Playwright, three.js.

**Spec:** `docs/superpowers/specs/2026-12-24-managers-do-the-work-design.md`

**Execution:** native, in worktree `managers-do-the-work`. The owner asked for the plan and the build together.

## Global Constraints

- English and Arabic for every text. Applied migrations are never edited.
- Agents are switched off, never deleted. Old reports, saved teams and planned runs keep working.
- Suites run in GitHub Actions, not locally; only lint and types run locally. Never deploy from this branch.
- Titles: "Sales Manager" / "مدير المبيعات", "Business Development Manager" / "مدير تطوير الأعمال".

## Review Focus

1. A run planned before the release, with a retired agent in its plan, finishes the old way (Task 2).
2. A run queued before the release that asked for a retired agent is not refused for leaving it out (Task 2).
3. A sales kit on a team with no sales specialist runs, and is not treated as a custom brief (Task 2).
4. Re-running the Consultant also re-runs the managers who used that work (Task 3).
5. A saved team holding only a retired agent and the Consultant survives the migration (Task 3).

### Task 1: Roles, office and diagram

**Files:** `src/lib/runs/{departments,office,floor,flow}.ts`, `src/lib/runs/validate.ts`, `src/components/office/{cast,stage}.ts`; tests `departments`, `office`, `floor`, `run-flow`.

**Produces:** `HANDS_ON: readonly ["sales", "bizdev"]`; `isHandsOn(m: string): boolean`; `RETIRED: Record<string, Manager>` (`sales_enablement` → `sales`, `partnerships` → `bizdev`); `FlowPlan.handsOn?: string[]`.

- [ ] Tests: `fullTeam(null)` has 16 people; `["commercial","seo"]` also has both hands-on managers; a retired agent's step belongs to its manager in the office; 16 desks; a plan with `handsOn` draws `spec:commercial>combine:sales`, puts the managers' reports after the Consultant, and draws `brief:bizdev>combine:bizdev` when that department has no specialists; a plan without `handsOn` is drawn as before.
- [ ] Implement. Sales has four desks, Business development one.
- [ ] The monitor fix is part of this task's commit.

### Task 2: The run

**Files:** `src/worker/core/{hierarchy,plan,run,types}.ts`, `src/worker/store/supabase-store.ts`, `src/lib/ai/{schemas,sample-input}.ts`; tests `worker-hierarchy`, `worker-fake-store`, `ai-fake-planner`.

**Produces:** `DeliverableType.managers: Manager[]`; `RunNeeds.managers: Manager[]`; `PlanCheck.mayBeEmpty?: boolean`; `TeamPlan.handsOn?: Manager[]`; `departmentsOf(agents: string[], managers?: readonly Manager[])`; `readsBriefFirst(typeKey, core, managers)`; `ownWork(manager: Manager): string` (section `YOUR OWN WORK IN THIS RUN`).

- [ ] Tests: a business development plan has no `spec:partnerships`; its manager gets `NARR-commercial` and the own-work section, alone and beside Sales; a sales kit with team `["commercial","seo"]` completes without `commercial_route`; the Director is always offered `sales` and `bizdev` for a go-to-market or custom brief; Review Focus 1 and 2.
- [ ] Implement. An empty plan is valid only when the manager has no specialists (`mayBeEmpty`). The managers' parts need visuals (`requireVisuals`) and fill the final report.

### Task 3: The database

**Files:** create `supabase/migrations/20261227000300_managers_do_the_work.sql`, `supabase/tests/460-managers-do-the-work.test.sql`; modify tests `050`, `060`, `430`; `database.types.ts`; `src/lib/runs/queries.ts`.

**Produces:** `deliverable_types.managers text[] not null default '{}'`, limited to the three departments.

- [ ] Tests: both agents inactive with prompts kept; deliverables as in the spec; both deliverables start on a team of `strategy`; the four prompts carry `--- OWN WORK v1 ---`; the Sales Planner no longer names Sales Enablement; Review Focus 4; the team constraint accepts one. Team clean-up is tested by running the same function the migration uses (`private.without_agents(text[], text[])`).
- [ ] Implement. `rerun_run_from` is replaced whole, with two changes: a hands-on manager's report needs `spec:commercial`, and re-running the Consultant re-runs hands-on reports.

### Task 4: Screens and texts

**Files:** `messages/{en,ar}.json`, `team-picker.tsx`, `landing-sections.tsx`, `deliverable-types-form.tsx`, `e2e/{run-inputs,office}.spec.ts`, `README.md` rules 35 and 36.

- [ ] Each manager's card shows `projects.team.managerAbout.<department>`; Business development shows without specialists. The admin form shows who leads a deliverable. The old sections read "Sales Manager: scripts and training" and "Business Development Manager: partners".
- [ ] E2E: a business development run shows `combine:bizdev` completed and no `spec:partnerships`; the office has 16 people.

### Task 5: Verify

- [ ] Lint and types locally. Push the branch with a temporary test-only workflow, fix what fails, then remove the workflow.
- [ ] One review of the whole branch. Real-model comparison only after the owner agrees to its cost.
