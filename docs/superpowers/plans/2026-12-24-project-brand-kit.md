# Project Brand Kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Brand kit step before Review in the project setup, with a kit per project that falls back to the agency's.

**Architecture:** A `client_brand_kits` table beside `brand_kits`, and one function, `private.project_brand`, that every client-facing function reads. The website has one matching reader, `getProjectBrandKit`. The existing form is reused.

**Tech Stack:** Next.js 16, next-intl, Supabase (Postgres, Storage), vitest, pgTAP, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-project-brand-kit-design.md`

## Global Constraints

- README architecture rules; applied migrations are never edited; texts in `messages/en.json` and `messages/ar.json`.
- Logos: PNG, JPEG or WebP, 512 KB, recognised by their bytes, path `<folder>/<uuid>.<ext>`.
- Suites run in GitHub Actions (`test.yml` on a pushed branch), never on the owner's computer.

## Review Focus

- The agency replaces its logo after a project copied it: the project's logo still shows (Task 2, unit: the copy is a new path in the project's folder).
- A strategist not assigned to the project: cannot save its kit or write its logo (Task 1, pgTAP).
- A project without its own kit removes the logo it inherited: the agency's file stays (Task 2, unit).
- A project at old step 7 (Review): opens Brand kit (Task 1, step kept; Task 3, unit).
- An agency with no kit: a project's own kit alone is enough to share (Task 1, pgTAP).

---

### Task 1: Database

**Files:** Create `supabase/migrations/20261230000100_project_brand_kits.sql`, `supabase/tests/480-project-brand-kits.test.sql`. Modify `supabase/tests/390-project-setup.test.sql`, `src/lib/supabase/database.types.ts`, `e2e/helpers.ts` (finished step is 8).

**Interfaces produced:**
- `public.client_brand_kits` (`client_id` primary key, `agency_id`, and the columns of `brand_kits`), readable with `can_access_client`.
- `public.save_project_brand_kit(_client uuid, _display_name, _primary, _accent, _contact, _footer, _logo_light, _logo_dark text) returns void`, for `can_edit_client`; logo folder is the client id.
- `private.project_brand(_client uuid)`: one row or none.

- [ ] pgTAP: roles, validation, fallback, shared report, approval page, share/PDF/slides/approval checks, finishing, logo folders, orphans.
- [ ] Migration: the above; `brand_logo_allowed` also for a project's folder; `create_share_link`, `get_shared_report`, `request_pdf_export`, `authorize_report_download`, `create_approval_link`, `get_approval_page` read `project_brand`; steps 1 to 8; `complete_project_setup` needs a kit; `worker_orphan_objects` sweeps `brand-logos` whose folder is neither an agency nor a project.
- [ ] Commit.

### Task 2: Reading and saving a kit in the app

**Files:** Modify `src/lib/brand/queries.ts`, `src/lib/brand/actions.ts`, `src/lib/reports/download-actions.ts`, `src/lib/approvals/actions.ts`, `src/lib/approvals/queries.ts`, `src/app/[locale]/app/[agencyId]/runs/[runId]/report/share/page.tsx`, `src/components/approvals/send-dialog.tsx`. Test `tests/unit/brand-actions.test.ts`, `tests/unit/report-download-action.test.ts`, `tests/unit/approval-lib.test.ts`.

**Interfaces produced:**
- `getProjectBrandKit(agencyId: string, clientId: string): Promise<(BrandKit & { own: boolean }) | null>`
- `defaultBrandKit(name: string): BrandKit`
- `saveProjectBrandKitAction(locale: Locale, clientId: string, form: FormData): Promise<ActionResult>`

- [ ] Unit tests: an inherited logo is copied into `<clientId>/`; the agency's file is never removed; the project's own replaced logo is.
- [ ] Implement, and switch every client-facing reader to `getProjectBrandKit`.
- [ ] Commit.

### Task 3: The step, the review and the profile section

**Files:** Modify `src/lib/projects/setup.ts`, `src/components/brand/brand-form.tsx`, `src/components/projects/setup/setup-review.tsx`, `setup-nav.tsx`, `src/components/projects/team-picker.tsx`, the setup and project pages, both message files, `README.md`. Test `tests/unit/project-setup.test.ts`, `e2e/project-setup.spec.ts`, `e2e/brand-kit.spec.ts`, `e2e/approvals.spec.ts`.

**Interfaces produced:** step key `brand`, between `team` and `review`; `BrandForm` prop `project?: { clientId: string; hasKit: boolean; setup: boolean }`.

- [ ] Unit: `openStep(undefined, 7)` is `brand`, `openStep("nonsense", 8)` is `review`.
- [ ] Implement; Continue skips saving when nothing changed and `hasKit`.
- [ ] E2E: the step in both languages, and a project's kit on its shared page only.
- [ ] README rules 20 and 32, and the hosted setup note.
- [ ] Commit, push the branch, read the Actions result.
