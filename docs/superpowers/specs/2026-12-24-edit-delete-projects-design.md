# Edit and delete projects

**Status:** approved in conversation, 2026-12-24.

**Why:** an agency should be able to fix a project's details, or remove a test, mistaken or finished project and free its place on the plan, without writing to support.

## What people see

- A "⋯" menu on each row of the projects list and on the project page: **Edit project** and **Delete project**.
- **Edit** (anyone who can edit the project): a window for the name and website, with a link to the full profile, or to the setup while it is unfinished.
- **Delete** (owners and admins only, also for a project whose setup is unfinished): a window that lists what will be lost with real counts, says it cannot be undone, and enables its button only when an "I understand" box is ticked **and** the project's name is typed. Focus starts on Cancel.
- While a run is queued, running or waiting for an answer, deleting is refused and the window says so.

## Rules

- Deletion is permanent and includes sent posts and client approvals. The owner chose this over a 30-day bin, which would make every list, link, limit and job learn to ignore deleted projects.
- `delete_project(_client, _name)` is the only way to delete: it checks the role, the name and running work again, and writes `client.deleted` with the name to the activity log. The direct delete right on `clients` is withdrawn.
- Names are compared after collapsing spaces and Unicode normalisation; letter case counts.
- Shared report and approval links stop at once. The worker's existing sweep then removes stored files of projects that no longer exist, from an hour after each was uploaded.
- The project's place on the plan is freed. Runs already used still count.
- English and Arabic; the privacy page says a project can be deleted in the app.

## Approaches

1. **Permanent delete through one database function, files swept by the worker (chosen).** Everything already cascades from `clients`; a failed file removal is retried by the sweep.
2. The website deletes the files itself: a closed tab or an error halfway leaves files behind, and it may not delete PDFs or previews.
3. A 30-day bin: safer against mistakes, far larger.
