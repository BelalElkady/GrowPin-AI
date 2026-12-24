# Go-to-market playbooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** a go-to-market run follows the B2B, B2C or hybrid playbook of its project.

**Architecture:** `src/lib/runs/playbook.ts` maps a business model to a playbook (shared with the start window). `src/worker/core/playbooks.ts` holds the text (worker only, README rule 16) and renders the block each step is given. `advanceRun` adds the blocks; the choice lives in the snapshot.

**Tech Stack:** TypeScript, Vitest, Postgres migration with pgTAP, next-intl, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-gtm-playbooks-design.md`

## Global Constraints

- Playbook text never reaches a browser bundle: nothing in `src/app`, `src/components` or `src/lib` imports it.
- Other deliverables get no new text. English and Arabic messages stay in step.
- Tests run in GitHub Actions on the branch, not locally (owner's rule).

## Review Focus

- A project without a business model: asked in the start window; an older run without one works as before.
- A run whose snapshot predates playbooks: no blocks added, no agents added.
- A team without the playbook's specialists: the run still completes without them.
- An agent named by the playbook that is also core: listed once.
- Business model changed after the start: the run keeps its playbook.

### Task 1: The mapping and the playbooks
- [ ] `playbookOf(typeKey: string, model: unknown): PlaybookKey | null`; tests for all five models, other deliverables and unknown values.
- [ ] `playbookAgents`, `playbookRoute`, `playbookBrief`, `playbookPart`, `playbookReport`, `playbookCheck`; each returns nothing for `null`. Tests: every added specialist has a part; hybrid holds both tracks; no agency names or fees.

### Task 2: The run
- [ ] `Snapshot.playbook`, set by `buildSnapshot` for a go-to-market run only.
- [ ] `advanceRun` adds the blocks to the route, briefs, specialists, combines, final report and check. Tests in `tests/unit/worker-playbooks.test.ts`.

### Task 3: The database
- [ ] Migration `20261231000100_gtm_playbooks.sql`: `business_model` first in go-to-market's `required_inputs`; ceiling 4; standards v4. pgTAP `490-gtm-playbooks.test.sql`; update 430.

### Task 4: The start window
- [ ] `run-playbook` line with messages `runs.start.playbook.<key>` in both languages; e2e in `run-inputs.spec.ts`; answer the new question in `runs.spec.ts`.

### Task 5: README rules 36 and 41; push the branch and read the Actions result
