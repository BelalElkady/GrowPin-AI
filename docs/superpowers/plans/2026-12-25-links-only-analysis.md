# Links Only Analysis Implementation Plan

**Goal:** Let a person start work from profile links only, and show that it is less accurate.

**Architecture:** `StartRunDialog` holds the choice and the links draft; `RunAccounts` shows it. The worker's snapshot carries `socialLinks`, which the context text and the agency's report read. No migration.

**Spec:** `docs/superpowers/specs/2026-12-25-links-only-analysis-design.md`

## Review Focus

- Saved links must not be cleared by starting with "Connect" chosen.
- A bad address holds the start back, and says so under the box.
- Snapshots stored before this have no `socialLinks`: no note, no error.
- One account read and another not: no "links only" note.
- The client's shared page never shows the note.

### Task 1: The agents and the snapshot

**Files:** `src/worker/core/context.ts`; test `tests/unit/worker-context.test.ts`

- [x] `Snapshot.socialLinks?: true`, set when the `social_profiles` fact has a value; `renderContext` then says the links were not opened.

### Task 2: The start window

**Files:** `src/components/runs/social-links.tsx` (new: `SocialLinks`), `run-accounts.tsx` (`links`, `mode`, `onMode`), `start-run-dialog.tsx`, `src/lib/runs/inputs.ts` (`linkAnswers`), messages; tests `tests/unit/run-accounts.test.ts`, `tests/unit/runs-inputs.test.ts`

- [x] `linkAnswers(fact, draft)` returns what `inputAnswers` does; nothing when blank with no fact.

### Task 3: The report

**Files:** `src/lib/reports/account-check.ts` (`linksOnly`), `src/lib/runs/queries.ts` (`RunDetail.socialLinks`), `report-view.tsx`, `report-sections.tsx`, `account-check-section.tsx` (`LinksOnlyNote`), messages; test `tests/unit/account-check-section.test.ts`

### Task 4: End to end, README rule 27, all suites, merge to main

**Files:** `e2e/accounts.spec.ts`, `README.md`
