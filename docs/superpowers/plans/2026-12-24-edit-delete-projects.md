# Edit and delete projects: implementation plan

**Goal:** edit and permanently delete a project from the projects list and the project page.

**Spec:** `docs/superpowers/specs/2026-12-24-edit-delete-projects-design.md`

**Constraints:** README architecture rules, in particular 5 (RPC-only tables have no write policy), 8 (both languages), 9 (logical CSS), 10 (`GP:` codes), 17 (the worker does background work).

## Review focus

- A project renamed while the window is open: refused with `name_mismatch`.
- A run started while the window is open: refused with `project_busy`.
- A name with double spaces or a different Unicode form: the name as shown can be typed.
- A malformed storage path: never swept.
- Files of a project that still exists: never swept, whatever their age.

## Task 1: database

Files: `supabase/migrations/20261228000100_delete_project.sql`, `supabase/tests/450-delete-project.test.sql`, `supabase/tests/020-isolation.test.sql`, `src/lib/supabase/database.types.ts`.

- [ ] Failing pgTAP: roles, name, busy, cascade, audit, usage kept, sweep.
- [ ] `project_contents(_client uuid)` returns `(reports, posts, approvals, files, contacts, accounts int, busy boolean)`, managers only.
- [ ] `delete_project(_client uuid, _name text) returns void`.
- [ ] `worker_orphan_objects` also lists `client-files` and `report-pdfs` objects whose project is gone.
- [ ] Withdraw the direct delete grant and policy on `clients`. All pgTAP files pass.

## Task 2: app

Files: `src/lib/errors.ts`, `src/lib/clients/delete.ts` (`sameProjectName(a, b): boolean`), `src/lib/clients/actions.ts` (`projectContentsAction`, `deleteProjectAction`), `src/components/projects/project-actions.tsx`, `edit-project-dialog.tsx`, `delete-project-dialog.tsx`, `client-table.tsx`, both project pages, `messages/*.json`, unit tests.

- [ ] Failing unit tests: `sameProjectName`, the new error codes and their messages, the actions' input checks.
- [ ] Implement; `npm run check` passes.

## Task 3: end to end and docs

Files: `e2e/project-delete.spec.ts`, `README.md` (rules 10 and a new 39).

- [ ] Edit from the list; delete guarded by box and name; a strategist sees no delete; a busy project is refused; a shared page is gone.
- [ ] pgTAP, `npm run check` and the full e2e suite pass.
