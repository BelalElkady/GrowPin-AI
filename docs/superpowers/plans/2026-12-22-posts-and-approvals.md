# Posts and Client Approvals Implementation Plan (part 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agency turns a finished AI calendar into editable posts, attaches designs, sends the client one link, and can mark a post as posted only after the client approved that version.

**Architecture:** Posts are their own records, changed only through `security definer` RPCs that lock the row and check its status. Sending snapshots a post into an immutable revision; a decision belongs to one revision. The worker copies a link's files into a private preview bucket and signs them, so the website never needs the service key; two public RPCs serve the client page.

**Tech Stack:** Next.js 16, React 19, Supabase (Postgres, RLS, Storage, pgTAP), next-intl, Zod 4, Vitest, Playwright. No new dependency: drag and drop uses native HTML drag events.

**Spec:** `docs/superpowers/specs/2026-12-22-agency-work-and-approvals-design.md` (sections 4.1 to 4.4, 4.6 contacts only, 5, 6, 7 item 1, 8). Tasks, projects, time, Request design, account owner, retainer and CSV import are parts 2 and 3.

## Global Constraints

- README rules apply to every task, in particular 1, 5, 6, 7, 8, 9, 10, 17, 20, 21, 24 and 26. Read `node_modules/next/dist/docs/` before using a Next.js API.
- Statuses, exactly: `draft`, `internal_review`, `ready`, `with_client`, `changes_requested`, `approved`, `posted`.
- Only an `approved` post can become `posted`. There is no override.
- Links last 14 days. The token is 64 lowercase hex characters. A link holds 1 to 60 posts of one client.
- Files: PNG, JPEG, WebP, GIF, MP4, PDF; at most 50 MB (52,428,800 bytes) each and 10 per post. SVG and MOV are refused. Type is decided by bytes, never by name.
- Storage per plan: `storage_gb`, default 5. Preview copies do not count.
- New `GP:` codes: `post_locked`, `post_conflict`, `post_not_ready`, `review_required`, `not_approved`, `already_answered`, `link_unavailable`, `limit_storage`, `calendar_mixed`. A task that first raises one adds it to `src/lib/errors.ts` (type and `GP_CODES`), both message files under `errors`, and README rule 10.
- Client pages: light theme, agency brand kit, no GrowPin branding, `noindex`, `no-referrer`.
- "Editor" below means `can_edit_client`; "manager" means `is_agency_manager`. Support has read access only.
- Every new table: RLS on, no direct write policies, `anon` has no access, `agency_id` and `client_id` columns, cascade with the client.
- Every RPC: `security definer set search_path = ''`, execute revoked from `public, anon`, granted only to the role named. `worker_*` RPCs go to `service_role` only.
- After each migration run `npm run db:types`. Migrations are named `202612220001xx`, in task order.
- Gate before each commit: `npx supabase db reset`, `npx supabase test db`, `npm run check`, `npm run e2e`. The local database is shared with the client-assistant worktree, so always reset first. Never run e2e against a server started by hand: Playwright reuses a running server, and `.env.local` may point that one at the hosted project.

## Calls made while planning

- Date and time are stored as the agency's wall clock (`date` and `time` columns), so changing the time zone never moves a post.
- The channel text limits are checked in the server action, using `src/lib/reports/channels.ts`. The database checks shape, allowed keys and size. Copying every limit into SQL would create a second source of truth.
- The client page shows the copy, not production notes: `category`, `pillar`, `visual_direction`, `aspect_ratio` and `image_prompt` never leave the database.
- A post that was never sent can be deleted. A sent post is kept, because its decisions are a record.
- Managers, not strategists, switch a client's internal review on or off.
- `internal_review` posts can still be edited; approving names the edit the reviewer saw, so a late change cannot slip through.
- Link opens are not counted: chat previews would make the number misleading.

## Review Focus

- **The agency withdraws a link while the client has it open, and the client then taps Approve.** Expected: "This link is no longer available"; the post stays `ready` (Task 7 pgTAP, Task 9 e2e).
- **Two people edit the same post.** Expected: the second save fails with `post_conflict`, and their typed text stays on screen (Task 3 pgTAP, Task 4 e2e).
- **The worker dies halfway through copying a link's files.** Expected: the link stays on "Preparing", the next attempt finishes it, and no decision is accepted before that (Tasks 7 and 8).
- **A phone typed as `٠١٠٠ ١٢٣ ٤٥٦٧` or `0100 123 4567`.** Expected: Arabic digits are understood, and a number without a country code is refused with a message that asks for one (Task 2 unit).
- **The person who sent a link loses access to the client before the client answers.** Expected: they get no notification and no email (Task 10 pgTAP).

---

### Task 1: Client page tabs

**Files:**
- Create: `src/components/clients/client-tabs.tsx`, `src/lib/clients/tabs.ts`
- Modify: `src/app/[locale]/app/[agencyId]/clients/[clientId]/page.tsx`, `src/components/clients/client-setup.tsx`, `src/components/clients/connected-accounts.tsx`, `src/components/reports/report-view.tsx`, `src/app/api/meta/callback/[platform]/route.ts`, `src/app/api/meta/connect/route.ts`, `src/app/[locale]/app/[agencyId]/clients/[clientId]/accounts/choose/page.tsx`, `messages/*.json`
- Test: `tests/unit/client-tabs.test.ts`, `tests/unit/meta-routes.test.ts`, `e2e/clients.spec.ts`, `e2e/accounts.spec.ts`, `e2e/knowledge-*.spec.ts`

**Interfaces:**
- Produces: `CLIENT_TABS = ["overview", "profile"] as const`; `type ClientTab`; `parseClientTab(raw: string | string[] | undefined): ClientTab` (anything unknown is `overview`); `clientTabHref(agencyId, clientId, tab, hash?): string` giving `/app/<a>/clients/<c>?tab=<tab>#<hash>`, with no query for `overview`.

Tasks 2 and 4 append `contacts` and `content`; part 2 appends tasks. A tab appears only when it works.

- [ ] **Step 1: Write the failing unit test** for both functions, including an array and an unknown value.
- [ ] **Step 2: Run** `npx vitest run tests/unit/client-tabs.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Tabs are links (`?tab=`), rendered as a `nav` with `aria-current="page"` and test ids `client-tab-<name>`. Overview holds the setup strip, members and support panel. Profile and sources holds the editor with gaps, website, accounts, documents and data files. The sections themselves do not change. The server cannot read a hash, so every existing link to `#client-profile`, `#client-website` or `#client-accounts` gains `tab=profile`; keep `account_error` working beside it.
- [ ] **Step 4: Update the existing tests** to open the right tab and expect the new addresses. No assertion is removed.
- [ ] **Step 5: Run the gate.** Expected: all pass.
- [ ] **Step 6: Commit** `feat: client page tabs`.

---

### Task 2: Contacts, internal review setting and agency time zone

**Files:**
- Create: `supabase/migrations/20261222000100_contacts_and_settings.sql`, `supabase/tests/320-contacts.test.sql`, `src/lib/contacts/{schema,queries,actions}.ts`, `src/components/clients/contacts-panel.tsx`, `src/lib/agency/time-zones.ts`
- Modify: client page and `src/lib/clients/tabs.ts` (add `contacts`), `src/components/settings/agency-settings-form.tsx`, settings page, `src/lib/agency/{actions,queries}.ts`, `messages/*.json`
- Test: `tests/unit/contact-schema.test.ts`, `e2e/contacts.spec.ts`

**Interfaces:**
- Tables: `client_contacts(id, agency_id, client_id, name 1..120, role ≤120, language 'ar'|'en', created_at)`, select with `can_access_client`. `client_contact_details(contact_id pk, agency_id, client_id, email, phone)`, select with `can_edit_client`.
- Columns: `clients.internal_review boolean not null default false`; `agencies.time_zone text` (null means not set, UTC is used).
- RPCs (`authenticated`):
  - `save_client_contact(_client uuid, _id uuid, _name text, _role text, _language text, _email text, _phone text) returns uuid`; null `_id` creates; editor.
  - `delete_client_contact(_id uuid) returns void`; editor.
  - `set_client_internal_review(_client uuid, _on boolean) returns void`; manager. Audit `client.internal_review`.
  - `set_agency_time_zone(_agency uuid, _zone text) returns void`; manager; the zone must be in `pg_timezone_names`. Audit `agency.time_zone`.
- TypeScript: `normalizePhone(raw: string): string | null`; `contactSchema`; `type Contact = { id; name; role; language: "ar" | "en"; email: string | null; phone: string | null }`; `listContacts(clientId): Promise<Contact[]>` (details are null when RLS hides them); `agencyZone(agency): string`.

- [ ] **Step 1: Write failing pgTAP tests.** An editor creates, edits and deletes. A viewer and a support grantee read names but get 0 rows from `client_contact_details`, and saving gives `GP:not_allowed`. An unassigned strategist and another agency read nothing. A strategist calling `set_client_internal_review` gets `GP:not_allowed`. `set_agency_time_zone(..., 'Mars/Base')` gives `GP:invalid_input`.
- [ ] **Step 2: Write failing unit tests.**

```ts
expect(normalizePhone("+20 100 123 4567")).toBe("+201001234567");
expect(normalizePhone("٠٠٢٠١٠٠١٢٣٤٥٦٧")).toBe("+201001234567"); // 00 prefix, Arabic digits
expect(normalizePhone("٠١٠٠ ١٢٣ ٤٥٦٧")).toBeNull(); // no country code
expect(normalizePhone("0100 123 4567")).toBeNull();
expect(normalizePhone("")).toBeNull();
```

- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement the migration and library.** The database accepts only phones matching `^\+[0-9]{8,15}$`, or null. The form shows a specific message when a typed phone does not normalise: "Start with the country code, for example +20".
- [ ] **Step 5: Implement the interface.** The Contacts tab lists contacts with add, edit and delete, and shows managers the internal review switch. Settings gets a time zone select filled from `Intl.supportedValuesOf("timeZone")`, plus UTC.
- [ ] **Step 6: Write the e2e test:** add a contact in English and Arabic; a viewer sees the name but no email or phone.
- [ ] **Step 7: Run the gate, then commit** `feat: client contacts, internal review setting and agency time zone`.

---

### Task 3: Posts in the database

**Files:**
- Create: `supabase/migrations/20261222000200_posts.sql`, `supabase/tests/330-posts.test.sql`
- Modify: `src/lib/errors.ts`, `messages/*.json`, `README.md` (rule 10), `tests/unit/errors.test.ts`

**Interfaces:**
- `posts(id, agency_id, client_id, channel, language 'ar'|'en'|'both', content jsonb, scheduled_on date, scheduled_time time, status, revision int default 0, edit_version int default 1, source_run_id → runs on delete set null, source_calendar_version int, source_position int, created_by, posted_at, created_at, updated_at)`. A time needs a date. Unique `(source_run_id, source_calendar_version, source_position)` where the run is not null.
- `work_comments(id, agency_id, client_id, post_id, author_id, body 1..4000, created_at)`. Both are readable with `can_access_client`.
- `private.valid_post_content(_channel text, _content jsonb) returns boolean`: an object of strings, at most 200,000 bytes, whose keys are `topic` or a part in `ALL_FIELDS` other than the two legacy caption parts.
- `private.lock_post(_id uuid) returns public.posts`: signs in, locks, checks editor. Unknown and not editable both give `GP:not_allowed`.
- RPCs (`authenticated`, editor unless stated):

| RPC | Allowed from | Result |
|---|---|---|
| `create_post(_client, _channel, _language, _content, _on, _time) returns uuid` | | `draft` |
| `save_post(_post, _base int, _content) returns int` | all but `with_client`, `posted` | `ready` and `approved` go to `draft`; others keep their status; returns the new `edit_version` |
| `schedule_post(_post, _on, _time) returns void` | all but `posted` | status and `edit_version` unchanged |
| `submit_for_review(_post) returns void` | `draft`, `changes_requested` | `internal_review` |
| `approve_internal(_post, _base int) returns void` (manager) | `internal_review` | `ready` |
| `return_to_draft(_post) returns void` | `internal_review`, `ready` | `draft` |
| `mark_posted(_post) returns void` | `approved` | `posted`, `posted_at = now()` |
| `unmark_posted(_post) returns void` | `posted` | `approved` |
| `delete_post(_post) returns void` | any, if `revision = 0` | removed |
| `add_post_comment(_post, _body) returns uuid` | any | |

- Errors: a status that does not allow the action gives `GP:post_locked`; a stale `_base` gives `GP:post_conflict`; `mark_posted` from any other status gives `GP:not_approved`.
- Audit: `post.created`, `post.review_requested`, `post.review_approved`, `post.returned`, `post.posted`, `post.unposted`, `post.deleted`.

- [ ] **Step 1: Write failing pgTAP tests.**
  - `mark_posted` gives `GP:not_approved` from each of the other six statuses, and works from `approved`.
  - A direct `update posts set status = 'posted'` by an owner gives `42501`.
  - Two saves with the same `_base`: the second gives `GP:post_conflict` and the first text stays.
  - Saving an `approved` post makes it `draft`; scheduling it leaves it `approved`.
  - Saving a `with_client` post gives `GP:post_locked`; scheduling it works.
  - `approve_internal` by a strategist gives `GP:not_allowed`; with a stale `_base`, `GP:post_conflict`.
  - A viewer reads but cannot write or comment. Support, an unassigned strategist and another agency behave as spec section 5 says.
  - Content with an unknown key, a number value or a legacy caption gives `GP:invalid_input`.
- [ ] **Step 2: Run** `npx supabase db reset && npx supabase test db`. Expected: FAIL, relation "posts" does not exist.
- [ ] **Step 3: Implement the migration.**
- [ ] **Step 4: Run the gate.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): posts, their statuses and comments`.

---

### Task 4: Content pages and post editor

**Files:**
- Create: `src/lib/posts/{content,filters,queries,actions}.ts`; `src/components/posts/{content-toolbar,month-view,post-list,post-editor,post-status,post-comments,new-post-dialog}.tsx`; `src/app/[locale]/app/[agencyId]/content/page.tsx`; `src/app/[locale]/app/[agencyId]/content/[postId]/page.tsx`
- Modify: `src/components/app-shell/sidebar.tsx` (`content` after `clients`, segment `content`), `src/lib/clients/tabs.ts` and the client page (add `content`), `messages/*.json`
- Test: `tests/unit/post-content.test.ts`, `tests/unit/post-filters.test.ts`, `e2e/posts.spec.ts`

**Interfaces:**
- Consumes: Task 3 RPCs; `channelGuide`, `limitIssues`, `Channel`.
- Produces:
  - `type PostStatus`, `POST_STATUSES`; `type PostContent = Partial<Record<string, string>>`
  - `editableFields(channel: Channel, language: "ar" | "en" | "both"): string[]`: `topic`, the guide's parts per language in guide order, then its neutral parts, then `visual_direction`.
  - `type PostIssue = { field: string; kind: "empty" } | ({ kind: "limit" } & LimitIssue)`
  - `postIssues(channel, language, content): PostIssue[]`: empty when the post may be sent. It reports the main part (`body` for a blog, `caption` otherwise) when blank in a required language, plus every `limitIssues` result.
  - `parsePostFilters(searchParams): { clientId: string | null; channel: Channel | null; status: PostStatus | null; view: "month" | "list"; month: string }`, with `month` as `YYYY-MM`.
  - `monthGrid(month: string, weekStart: 0 | 1 | 6): string[]`: whole weeks of ISO dates.
  - `type PostSummary = { id; clientId; clientName; channel; topic; scheduledOn; scheduledTime; status; waitingSince: string | null }`; `listPosts(agencyId, filters)`; `getPost(id): Promise<PostDetail | null>`.
  - Actions named after the RPCs: `createPostAction`, `savePostAction`, `schedulePostAction`, `submitForReviewAction`, `approveInternalAction`, `returnToDraftAction`, `markPostedAction`, `unmarkPostedAction`, `deletePostAction`, `addCommentAction`. Each returns `ActionResult`.

- [ ] **Step 1: Write failing unit tests.**
  - `postIssues`: an Instagram caption of 2,201 characters is a limit issue and 2,200 is not; `both` with a blank `caption_en` is `empty`; an X thread checks each post; a blog with a blank `body_ar` is `empty`.
  - `monthGrid("2027-01", 0)` has 42 dates, from `2026-12-27` to `2027-02-06`.
  - `parsePostFilters` ignores invalid values and falls back to the current month.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement the library.** Weeks start on Sunday in both languages.
- [ ] **Step 4: Implement the content page.** Month view from `md` up, list by day below it, and a "No date yet" row. Dragging a card to a day calls `schedulePostAction` and moves it back with a toast on failure. Each card also has a "Move to date" menu with a date input, which is the keyboard route. The client tab reuses the same components with the client fixed. Viewers get no drag, menu or New button. Until a time zone is set, managers see a prompt linking to Settings.
- [ ] **Step 5: Implement the post page.** One field per `editableFields`, `dir` by the field's language, live counts, and issues listed at the top. Buttons depend on status and role. Editing an `approved` post asks first: "The client approved this version. Editing it means asking them again." On `post_conflict`, keep the typed text and offer "Copy my text" and "Reload".
- [ ] **Step 6: Write the e2e tests.** In both languages: create, edit, move by menu, comment, submit and approve internally. Two browser contexts saving the same post show the conflict and keep the second person's text. A viewer sees no controls.
- [ ] **Step 7: Run the gate, then commit** `feat: content calendar and post editor`.

---

### Task 5: Add posts from a finished calendar

**Files:**
- Create: `supabase/migrations/20261222000300_calendar_posts.sql`, `supabase/tests/340-calendar-posts.test.sql`, `src/components/posts/add-from-calendar.tsx`
- Modify: `src/lib/posts/{queries,actions}.ts`, `src/components/reports/report-view.tsx`, `messages/*.json`
- Test: `e2e/calendar.spec.ts`

**Interfaces:**
- `runs.calendar_version int not null default 1`.
- `rerun_run_from` is recreated from `20261214000100_channel_calendars.sql` with one change: `calendar_version` goes up by 1 when `_step_key` is `plan`, `calendar` or `spec:*`. Steps `consolidate`, `qa`, `consolidate_r1` and `qa_r1` leave it alone.
- `add_calendar_posts(_run uuid, _positions int[], _override boolean) returns int` (editor): the number of posts created. Positions start at 1 and follow the saved calendar's order.
- `calendarPostState(runId): Promise<{ added: number[]; earlierVersion: number }>`: positions added from the current version, and how many posts came from earlier ones. `addCalendarPostsAction(locale, runId, positions, override)`.

- [ ] **Step 1: Write failing pgTAP tests.**
  - Adding positions 1 and 3 creates two drafts with the right date, channel, language, content and source.
  - Adding `{1,2,3}` afterwards returns 1. Adding the same again returns 0.
  - After `rerun_run_from(run, 'calendar')` and a new result, adding position 1 creates a second post and leaves the first unchanged. After a `qa` re-run, it returns 0.
  - `blocked` gives `GP:share_blocked` even with the override. `needs_revision` and `not_checked` give `GP:share_needs_override`, then work with it and write audit `post.qa_override`.
  - An older mixed calendar gives `GP:calendar_mixed`. A position outside the calendar gives `GP:invalid_input`. A viewer gets `GP:not_allowed`.
  - A blog calendar in both languages keeps `body_ar` and `body_en` in one post.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement the migration.** Content is read from `runs.result` in the database, never sent by the browser. The calendar is at `result->'data'->'data'->'calendar'`, or `result->'data'->'calendar'` for the flatter shape that `parseReportData` also accepts. Lock the run row; insert with `on conflict do nothing`. Copy only allowed content keys. Language comes from `runs.options`. Audit `post.added_from_calendar` once, with the count.
- [ ] **Step 4: Implement the button and dialog** in the report's calendar actions. Posts are ticked by default, added ones are disabled and marked "Added", and the override tick box follows the share page's wording. If `earlierVersion > 0`, say that posts from the earlier run stay as they are.
- [ ] **Step 5: Extend the e2e test:** in both languages, add three posts, reopen the dialog, see them marked, and find them on the content page.
- [ ] **Step 6: Run the gate, then commit** `feat: add posts from a finished calendar`.

---

### Task 6: Files on posts

**Files:**
- Create: `supabase/migrations/20261222000400_work_files.sql`, `supabase/tests/350-work-files.test.sql`, `src/lib/files/sniff.ts`, `src/lib/posts/{files,file-actions}.ts`, `src/components/posts/post-files.tsx`
- Modify: `src/lib/security/headers.ts`, `src/lib/admin/{actions,queries,validate}.ts`, `src/components/admin/plans-form.tsx`, `src/lib/errors.ts`, `messages/*.json`, `README.md` (rules 10, 18, 24)
- Test: `tests/unit/sniff.test.ts`, `tests/unit/security-headers.test.ts`, `tests/unit/admin-plan-validate.test.ts`, `e2e/post-files.spec.ts`

**Interfaces:**
- Private bucket `work-files`, limit 52,428,800 bytes, `allowed_mime_types` set to the six types. Path `<agency>/<client>/<uuid>.<png|jpg|webp|gif|mp4|pdf>`. Storage policies: select with `can_access_client`, insert with `can_edit_client`, no update or delete.
- `work_files(id, agency_id, client_id, post_id, kind 'file'|'link', name 1..255, storage_path unique, mime, size_bytes, url, position, removed_at, uploaded_by, created_at)`; readable with `can_access_client`.
- `plans.storage_gb int not null default 5 check (1..10000)`; `admin_set_plan_storage(_key text, _gb int) returns void`, in the style of `admin_set_plan_prices`; `agency_storage(_agency uuid) returns table (used_bytes bigint, limit_bytes bigint)` for members.
- RPCs (editor):
  - `register_work_file(_post uuid, _path text, _name text, _mime text) returns uuid`: size comes from `storage.objects`; the MIME type must match the extension; over the plan gives `GP:limit_storage`. Lock the agency row, so two uploads cannot both take the last space.
  - `add_work_link(_post uuid, _url text, _name text) returns uuid`: `https://` only, at most 2,000 characters.
  - `remove_work_file(_id uuid) returns void`: deletes the row, or sets `removed_at` when a revision holds it.
  - All three follow `save_post`: same locked statuses, `ready` and `approved` go to `draft`, `edit_version` goes up. An 11th item gives `GP:invalid_input`.
- `worker_orphan_objects(_limit int) returns table (bucket text, path text)`: objects in `work-files` older than 1 hour with no row. Task 7 adds the preview bucket.
- `sniffWorkFile(head: Uint8Array): { mime: string; ext: string } | null`.

- [ ] **Step 1: Write failing `sniff` tests** with real leading bytes for the six types. MP4 is an `ftyp` box whose brand is `isom`, `iso2`, `mp41`, `mp42`, `avc1`, `M4V ` or `dash`; brand `qt  ` returns null. SVG, HTML named `.png`, and fewer than 12 bytes return null.
- [ ] **Step 2: Write the failing header test:** the policy contains `media-src 'self' blob: <supabase origin>`.
- [ ] **Step 3: Write failing pgTAP tests:** registering a missing object, a path of another client, a wrong MIME type, and a file over the plan's remaining space are all refused; adding a file to an `approved` post makes it `draft`; adding one to a `with_client` post gives `GP:post_locked`; a viewer reads but cannot add; no signed-in user can delete an object.
- [ ] **Step 4: Run all three.** Expected: FAIL.
- [ ] **Step 5: Implement.** The browser uploads straight to Storage, as `upload-button.tsx` does. The action then signs the path under the user's session, reads bytes 0 to 4095 with a `Range` header, sniffs them, and registers the file. A refused object is left for the orphan sweep. Thumbnails use addresses signed for one hour.
- [ ] **Step 6: Write the e2e tests:** an image and an MP4 upload and show; a text file renamed `.png` is refused; a MOV is refused with "Use MP4, or paste a link".
- [ ] **Step 7: Run the gate, then commit** `feat: designs and links on posts`.

---

### Task 7: Approval links in the database

**Files:**
- Create: `supabase/migrations/20261222000500_approvals.sql`, `supabase/tests/360-approvals.test.sql`, `supabase/tests/370-approval-worker.test.sql`
- Modify: `src/lib/errors.ts`, `messages/*.json`, `README.md` (rule 10)

**Interfaces:**
- `post_revisions(id, agency_id, client_id, post_id, number, content, scheduled_on, scheduled_time, files jsonb, created_by, created_at)`, unique `(post_id, number)`. A trigger refuses every update. `files` items are `{ id, kind, name, path, mime, size, url }`.
- `approval_links(id, agency_id, client_id, contact_id → on delete set null, contact_name, language, token unique, expires_at, withdrawn_at, expired_at, preview_status 'queued'|'running'|'ready'|'failed', attempts, lease_token, lease_until, previews_deleted_at, expiring_notified_at, created_by, created_at)`. Readable with `can_access_client`, but `token` and the lease columns are left out of the column grant.
- `approval_items(id, agency_id, client_id, link_id null, post_id, revision_id unique, position, decision null|'approved'|'changes', note ≤2000, decided_at, decided_via 'link'|'recorded', recorded_by, closed_at)`. Unique `(post_id)` where `decision is null and closed_at is null`. A null `link_id` is an approval recorded with no link.
- `approval_previews(link_id, file_id, path, signed_path)`, primary key `(link_id, file_id)`; no access for signed-in users.
- Private bucket `approval-previews`, same types and size, no policies. Path `<link id>/<file id>.<ext>`.
- RPCs (`authenticated`, editor):
  - `create_approval_link(_contact uuid, _posts uuid[], _bases int[]) returns uuid`
  - `approval_link_token(_link uuid) returns text`
  - `withdraw_approval_link(_link uuid) returns void`
  - `retry_approval_previews(_link uuid) returns void`: only from `failed`.
  - `record_approval(_post uuid, _contact uuid, _base int, _note text) returns void`
- RPCs (`anon`, `authenticated`):
  - `get_approval_page(_token text) returns jsonb`, declared `stable`, so it cannot write. Null when unknown, withdrawn or expired. Otherwise `{ brand, client_name, contact_name, language, time_zone, preparing, items: [{ id, channel, language, content, scheduled_on, scheduled_time, files: [{ id, kind, name, mime, url }], decision, note }] }`. While preparing, `items` is `[]`.
  - `decide_approval(_token text, _items uuid[], _decision text, _note text) returns void`
- RPCs (`service_role`):
  - `worker_claim_previews(_lease_seconds int) returns table (link_id uuid, lease_token uuid, attempt int, expires_at timestamptz, files jsonb)`
  - `worker_renew_previews(_link uuid, _token uuid, _lease_seconds int) returns boolean`: false when lost, withdrawn or expired.
  - `worker_finish_previews(_link uuid, _token uuid, _files jsonb) returns boolean`: `_files` is `[{ file_id, path, signed_path }]`.
  - `worker_fail_previews(_link uuid, _token uuid, _retry boolean) returns boolean`
  - `worker_claim_preview_cleanup(_limit int) returns table (link_id uuid)` and `worker_finish_preview_cleanup(_link uuid) returns void`
  - `worker_expire_approvals() returns int`

**Rules:**
- Sending is allowed from `ready`, from `changes_requested`, and from `draft`. When the client's internal review is on, only `ready` may be sent; anything else gives `GP:review_required`. Recording an approval follows the same rule, and is also allowed from `with_client`.
- Creating a link needs a brand kit, a contact of the same client, and 1 to 60 distinct posts of that client. It writes one revision per post and moves each post to `with_client`. A link with no stored files starts as `ready`; outside links are not copied.
- `decide_approval` locks the link, then its items, then the posts in id order. It is all or nothing. Any answered item gives `GP:already_answered`. An unknown, withdrawn, expired or still preparing link gives `GP:link_unavailable`. `changes` needs a note that is not blank and exactly one item.
- Withdrawal and expiry set `closed_at` on unanswered items only and move those posts to `ready`. Every post RPC, `create_approval_link` and `record_approval` first close expired links for that client, so a stale `with_client` never blocks anyone between sweeps.
- Page content leaves out the production-note keys named under "Calls made while planning".
- Audit: `approval.sent`, `approval.withdrawn`, `approval.expired`, `approval.decided` (metadata `via`, `decision`, `contact`), `approval.recorded`. Never the token.

- [ ] **Step 1: Write failing tests in `360-approvals`.**
  - Send, approve, `mark_posted`: works. Send, request changes, edit, resend, approve: revision 2 is approved, and revision 1 keeps its note.
  - Approve, then edit: `mark_posted` gives `GP:not_approved`.
  - Deciding twice gives `GP:already_answered` and the first answer stays. `[answered, open]` changes nothing at all.
  - Withdrawn, expired, unknown and malformed tokens: the page is null and deciding gives `GP:link_unavailable`. The post is `ready`; an answered post in the same link stays `approved`.
  - Calling `get_approval_page` ten times leaves posts, items and links unchanged.
  - An item of another link gives `GP:link_unavailable`. The page has no comment, email, phone, production note or storage path.
  - A post already in a live link gives `GP:post_locked`.
  - Internal review on: `draft` gives `GP:review_required`.
  - `record_approval` stores `via = recorded` and the person, and the page of a live link then shows that item as answered.
  - A viewer cannot read `token` (`42501`) or call `approval_link_token`.
  - An update to `post_revisions` fails, even as `postgres`.
- [ ] **Step 2: Write failing tests in `370-approval-worker`.** A link with files is preparing and refuses decisions. A claim whose lease ran out can be claimed again; the old token can no longer finish. After 3 attempts it is `failed`. Finishing after a withdrawal returns false. Cleanup lists withdrawn and expired links once, and never one still being copied. `anon` and `authenticated` cannot call any `worker_*` function.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement the migration.** Follow `pdf_exports` for the queue. Extend `worker_orphan_objects` to preview objects whose link no longer exists.
- [ ] **Step 5: Run the gate, then commit** `feat(db): approval links, versions and decisions`.

---

### Task 8: Worker previews and upkeep

**Files:**
- Create: `src/worker/approvals/{job,store}.ts`
- Modify: `src/worker/core/queue-worker.ts`, `src/worker/main.ts`, `scripts/run-local-job.ts`, `e2e/helpers.ts`
- Test: `tests/unit/worker-approvals.test.ts`, `tests/unit/worker-queue.test.ts`

**Interfaces:**
- Consumes: Task 6 `sniffWorkFile`, `worker_orphan_objects`; Task 7 `worker_*` RPCs.
- Produces:

```ts
type PreviewFile = { id: string; path: string };
type PreviewJob = { linkId: string; leaseToken: string; attempt: number; expiresAt: string; files: PreviewFile[] };
type PreviewResult = { fileId: string; path: string; signedPath: string };
interface ApprovalStore {
  claim(leaseSeconds: number): Promise<PreviewJob | null>;
  renew(job: PreviewJob, leaseSeconds: number): Promise<boolean>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, bytes: Uint8Array, mime: string): Promise<void>; // upsert
  sign(path: string, expiresAt: string): Promise<string>; // path and query only
  finish(job: PreviewJob, files: PreviewResult[]): Promise<boolean>;
  fail(job: PreviewJob, retry: boolean): Promise<void>;
  removeLinkFiles(linkId: string): Promise<void>;
  claimCleanup(limit: number): Promise<string[]>;
  finishCleanup(linkId: string): Promise<void>;
  expire(): Promise<number>;
  removeOrphans(limit: number): Promise<number>;
}
runApprovalPreviews(deps: { store: ApprovalStore; log?: (line: string) => void }): Promise<"none" | "ready" | "retry" | "failed" | "lost">
approvalUpkeep(deps): Promise<{ expired: number; cleaned: number; orphans: number }>
```

- `QueueWorkerOptions.approvals?: { runOnce: () => Promise<string>; upkeep: () => Promise<...> }`. `runLocalJob("previews", linkId)` for e2e.

- [ ] **Step 1: Write failing tests with a fake store.**
  - Two files are copied one at a time, with the lease renewed before each, then finished.
  - A file whose bytes are not an allowed type fails the job at once, with no retry.
  - A read error on attempt 1 retries; on attempt 3 it fails for good.
  - When `renew` or `finish` returns false, nothing is removed (another worker may hold the link) and the result is `lost`.
  - A second attempt after a crash writes the same paths and finishes.
  - One failing cleanup does not stop the next. Log lines never contain a signed address or a token.
- [ ] **Step 2: Run** `npx vitest run tests/unit/worker-approvals.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Lease 300 seconds. The type is taken from the bytes, and the copy is stored with that content type, never the one the uploader sent. `sign` strips the origin, because the worker and the browser may reach Storage at different addresses. Previews run one at a time in `tick`, like PDF. Cleanup also runs in `tick`, 5 links at a time, so withdrawn files go within seconds. Expiry and orphans run in `housekeeping`, and their failure never stops the other work.
- [ ] **Step 4: Run the gate, then commit** `feat(worker): approval previews and their clean-up`.

---

### Task 9: Sending, tracking and the client page

**Files:**
- Create: `src/lib/approvals/{validate,queries,actions,message}.ts`; `src/components/approvals/{send-dialog,link-panel,record-approval-dialog,approval-page,approval-item}.tsx`; `src/app/[locale]/a/[token]/page.tsx`
- Modify: content page and post page (select posts, send, history), `messages/*.json`
- Test: `tests/unit/approval-lib.test.ts`, `e2e/approvals.spec.ts`

**Interfaces:**
- Consumes: Task 4 `postIssues`; Task 7 RPCs; Task 8 `runLocalJob("previews", ...)`.
- Produces: `approvalUrl(siteUrl, language, token)` giving `<site>/<ar|en>/a/<token>`; `whatsappUrl(phone: string | null, text: string)` giving `https://wa.me/<digits>?text=<encoded>`, with no digits when there is no phone; `approvalMessage(language, { contact, agency, count, url })`; `getApprovalPage(token): Promise<ApprovalPage | null>` (Zod-checked, wrapped in `cache`); `listPostHistory(postId)`; `createApprovalLinkAction`, `withdrawApprovalLinkAction`, `retryPreviewsAction`, `recordApprovalAction`, and the public `decideApprovalAction(locale, token, itemIds, decision, note)`.

- [ ] **Step 1: Write failing unit tests** for both addresses, Arabic text encoding, the message in both languages, and `createApprovalLinkAction` and `recordApprovalAction` refusing with `post_not_ready` when any post has a `postIssues` entry.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement sending.** Selecting posts of two clients disables Send and says why. Without a brand kit, link to the brand kit page. With no contact, add one inside the dialog. After creating: Copy link, Open WhatsApp, and the preview state, which refreshes until it is ready; `failed` shows Retry. The post page shows each version with "Approved through the link sent to Mona" or "Approval recorded by Omar", and "With client (3 days)" on cards.
- [ ] **Step 4: Implement the client page** as drawn in spec 4.4. Reuse the brand and layout pieces of `shared-report-view.tsx`, always light. Text renders as React nodes, and blog Markdown through the existing narrative renderer. Images and `<video controls playsinline preload="metadata">` load from `NEXT_PUBLIC_SUPABASE_URL` plus the signed path. PDFs and outside links open in a new tab with `rel="noopener noreferrer"`. State that answers are recorded under the contact's name. "Approve all remaining" sends the ids on screen and asks for confirmation. Preparing pages refresh every 5 seconds. The unavailable page matches `/r/[token]`.
- [ ] **Step 5: Handle late answers.** `already_answered` reloads and shows the recorded answer. `link_unavailable` replaces the page with the unavailable message.
- [ ] **Step 6: Write the e2e tests** at 390 px wide, in Arabic and English, with a signed-out context:
  - Send two posts with an image and an MP4, wait for "Preparing" to clear, and check that the video has a duration.
  - Approve one, request changes on the other, fix, resend, approve, mark as posted.
  - Withdraw while the page is open, tap Approve, and see the unavailable page; the post is Ready to send.
  - Loading the page five times changes nothing. No "GrowPin" appears in the page or its title. The `robots` and `referrer` tags are present.
  - Mark as posted is not offered before approval.
- [ ] **Step 7: Run the gate, then commit** `feat: client approval by link`.

---

### Task 10: Notifications

**Files:**
- Create: `supabase/migrations/20261222000600_work_notifications.sql`, `supabase/tests/380-work-notifications.test.sql`
- Modify: `src/lib/notifications/{queries,format}.ts`, `src/components/app-shell/notification-bell.tsx`, `src/worker/core/{notify-email,queue-worker,types}.ts`, `src/worker/store/supabase-store.ts`, `tests/unit/worker-fake-store.ts`, `messages/*.json`
- Test: `tests/unit/worker-notify-email.test.ts`, `tests/unit/notification-format.test.ts`, `supabase/tests/100-notifications.test.sql`, `e2e/approvals.spec.ts`

**Interfaces:**
- `notifications.run_id` becomes nullable; new columns `link_id → approval_links on delete cascade` and `email_after timestamptz not null default now()`. New kinds `post_review_needed`, `approval_answered`, `approval_expiring`. Run kinds need a run; approval kinds need a link.
- `private.notify_work(_user, _agency, _client, _link, _kind, _email_delay interval)`: does nothing unless `private.user_can_see_client`. It reuses the row for the same user, kind, and link or client when that row has not been emailed and is under 1 hour old: it becomes unread again and keeps the earlier of the two `email_after` times. Take a transaction advisory lock on those keys.
- `worker_claim_notification_emails` is dropped and recreated with `link_id uuid, approved int, changes int, unanswered int, waiting int` added; it claims only rows with `email_after <= now()`. Re-grant to `service_role`.
- `worker_expire_approvals` also notifies for links that expire within 2 days with unanswered posts, once each.
- `buildEmail(job: EmailJob, siteUrl: string): BuiltEmail` replaces `buildRunEmail` and picks the wording by kind. Run emails do not change by a character.

| Kind | Who | Email |
|---|---|---|
| `post_review_needed` | managers, except the submitter | after 10 minutes, one per client |
| `approval_answered` | the sender of the link | 10 minutes after the first answer, or at once when all are answered |
| `approval_expiring` | the sender of the link | at once |

`approval_answered` covers both "client approved" and "client requested changes": one message with both counts, such as "Mona answered: 10 approved, 2 need changes".

- [ ] **Step 1: Write failing pgTAP tests.** Twelve separate approvals make one row and one claimed email with `approved = 12`. An answer after the email was sent makes a new row. A sender who was removed from the client gets nothing. A recorded approval notifies nobody. The expiry notice is made once. Run notifications still behave as `100-notifications` says.
- [ ] **Step 2: Write failing unit tests** for the three emails in both languages, with an escaped contact name and links to `/<locale>/app/<agency>/content`.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement,** calling `notify_work` from `submit_for_review` and `decide_approval`. The bell links run kinds to the run and the others to the client's content.
- [ ] **Step 5: Extend the approvals e2e test:** after the client answers, the sender's bell shows the counts.
- [ ] **Step 6: Run the gate, then commit** `feat: notifications for reviews and client answers`.

---

### Task 11: Rules, release notes and the full journey

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-11-16-growpin-saas-design.md`
- Create: `e2e/content-journey.spec.ts`

- [ ] **Step 1: Write the journey test** in both languages: finished blog and Instagram calendars, add posts, edit, attach, send, request changes, fix, resend, approve, mark as posted. Include one run whose quality check did not pass, added with the override.
- [ ] **Step 2: Add README rule 28 (posts):** posts change only through their RPCs; a decision belongs to one revision; editing after approval removes it; only an approved post can be marked as posted. Why: "approved" must mean the client saw exactly this.
- [ ] **Step 3: Add README rule 29 (approval links):** the two public functions, what they never return, that reading never writes, that only the worker makes and deletes preview copies, and that types are read from bytes. Why: a link is a public door.
- [ ] **Step 4: Add the hosted setup note:** push migrations `20261222000100` to `20261222000600`, then deploy the website and worker together; Supabase Storage's global upload limit must be at least 50 MB; without a running worker, links with files stay on "Preparing".
- [ ] **Step 5: In the original SaaS design,** mark editable calendars as replaced by the new spec. Task boards follow in part 2.
- [ ] **Step 6: Run the gate a final time and commit** `docs: rules for posts and approval links`.
