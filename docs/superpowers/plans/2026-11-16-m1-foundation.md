# Milestone 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in agency team can create an agency, invite members with roles, add clients and assign them to members, and use the whole app in English or Arabic (right to left), in dark or light theme, with agency and client isolation enforced by the database and proven by tests.

**Architecture:** Next.js App Router app with locale-prefixed routes (`/en/...`, `/ar/...`) and the agency in the URL (`/[locale]/app/[agencyId]/...`), so there's no per-user "current agency" state on the server. Supabase provides Postgres, Auth and RLS. Every mutation that crosses a permission boundary is a `security definer` RPC with explicit checks. Reads go through RLS with the user's own session. The app never uses the service-role key in this milestone.

**Tech Stack:** Next.js (latest, App Router, TypeScript), Tailwind CSS v4, shadcn/ui + Radix (`DirectionProvider`), next-intl v4, next-themes, @supabase/ssr + @supabase/supabase-js, Supabase CLI (local stack in Docker), pgTAP (`supabase test db`), Vitest, Playwright, Zod, Resend (optional, invitations), lucide-react.

**Spec:** `docs/superpowers/specs/2026-11-16-growpin-saas-design.md` (milestone 1 = §11 item 1; §2 users and roles, §6 carried-over isolation model, §7.1, §7.2, §7.8 interface languages, §7.10 support-access design, §8 audit log).

## Global Constraints

- Locales are exactly `en` and `ar`. `ar` renders `dir="rtl"`, and every page works in both.
- The default theme is **dark**. A **light** theme is available. GrowPin primary is yellow `#F5EF42` on near-black.
- Agency roles are exactly `owner`, `admin`, `strategist`, `viewer`. Invitations can grant `admin`, `strategist` or `viewer` (never `owner`). Only owners invite or manage admins. An agency always keeps at least one owner.
- Invitations expire after **7 days**. Accepting one requires a **confirmed** email equal to the invited email (case- and whitespace-insensitive).
- RLS is enabled on every `public` table. `anon` has no table access. Tables changed by RPCs have no direct write policies.
- No service-role key in app code in this milestone. Secrets stay server-only, and only `NEXT_PUBLIC_*` values may reach the browser (BRD BR-04).
- Platform admins get **no** access to agency client data. Support access (`support_grants`) is read-only, time-limited (≤ 7 days) and revocable. The table and RLS hook ship now, the UI in milestone 7.
- Every user-visible string goes through next-intl. `messages/en.json` and `messages/ar.json` have identical key sets.
- Styling uses **logical** direction utilities only (`ms-/me-/ps-/pe-/start-/end-/text-start/text-end/rounded-s/rounded-e/border-s/border-e`), never `ml-/mr-/pl-/pr-/left-/right-/text-left/text-right/rounded-l/rounded-r/border-l/border-r`.
- Database errors raised by RPCs use the message format `GP:<code>`. The codes are `not_authenticated`, `not_allowed`, `invalid_input`, `not_found`, `already_member`, `invitation_invalid`, `invitation_email_mismatch`, `email_unconfirmed`, `last_owner`.
- Node ≥ 22 and npm.

## Review Focus

1. **An invited email typed with different case or spaces** (`" Sara@Agency.com "` invited, user signs up as `sara@agency.com`) must still be accepted. The test is in Task 4.
2. **The same invitation opened twice, or by someone already in the agency,** must not error confusingly and must never change an existing member's role. The test is in Task 4.
3. **A member removed from an agency** who opens a bookmarked agency URL, or whose saved last agency is the one they left, gets a clear "no access" page or a fallback landing, never a crash. Tests are in Task 7 (unit) and Task 8 (e2e).
4. **An open redirect through `?next=`** on sign-in, the auth callback and the invite flow is rejected. The test is in Task 6.
5. **The Arabic layout** breaks if anyone uses physical CSS classes, and mixed Arabic and Latin text (brand names) must stay readable. Tests are in Task 5 (logical-CSS scan) and Task 7 (sidebar sits on the right in `/ar`).

---

## File Structure

```
.env.example                      env var names, no values
messages/en.json, messages/ar.json
supabase/config.toml
supabase/migrations/
  20261116000100_core_schema.sql      tables, triggers, grants
  20261116000200_access_helpers.sql   permission functions
  20261116000300_rls_policies.sql     policies
  20261116000400_rpcs.sql             mutations + audit
supabase/tests/
  000-helpers.sql                     test helpers (persist; no rollback)
  010-schema.test.sql
  020-isolation.test.sql
  030-rpcs.test.sql
src/
  proxy.ts                           next-intl + Supabase session refresh (name it middleware.ts if the installed Next.js is < 16)
  i18n/routing.ts, request.ts, navigation.ts
  app/globals.css                    theme tokens
  app/auth/callback/route.ts
  app/[locale]/layout.tsx
  app/[locale]/page.tsx              public landing
  app/[locale]/(auth)/sign-in/page.tsx, sign-up/page.tsx
  app/[locale]/invite/[token]/page.tsx
  app/[locale]/app/page.tsx          landing redirect
  app/[locale]/app/new-agency/page.tsx
  app/[locale]/app/[agencyId]/layout.tsx       membership guard + shell
  app/[locale]/app/[agencyId]/page.tsx         home
  app/[locale]/app/[agencyId]/clients/...      list, new, [clientId]
  app/[locale]/app/[agencyId]/team/page.tsx
  app/[locale]/app/[agencyId]/settings/page.tsx
  app/[locale]/app/[agencyId]/{deliverables,runs,brand-kit,billing}/page.tsx   coming-soon
  components/ui/*                    shadcn (logical classes only)
  components/app-shell/sidebar.tsx, agency-switcher.tsx, user-menu.tsx, coming-soon.tsx
  components/theme-toggle.tsx, locale-switch.tsx, theme-sync.tsx
  components/team/*, components/clients/*
  lib/supabase/server.ts, browser.ts, proxy.ts, database.types.ts (generated)
  lib/i18n/direction.ts
  lib/errors.ts
  lib/auth/actions.ts, safe-next.ts, require-user.ts
  lib/agency/permissions.ts, landing.ts, queries.ts, actions.ts
  lib/team/actions.ts
  lib/clients/schema.ts, queries.ts, actions.ts
  lib/prefs/actions.ts
  lib/email/invitation-template.ts, send-invitation.ts
tests/unit/*.test.ts
e2e/*.spec.ts, e2e/helpers.ts
```

---

### Task 1: Scaffold the app and tooling

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts`, `playwright.config.ts`, `.env.example`, `.nvmrc`, `src/app/*` (scaffold defaults)
- Modify: `.gitignore` (merge scaffold entries into the existing file and keep `.superpowers/`)

**Interfaces:**
- Produces: npm scripts `dev`, `build`, `start`, `lint`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `e2e` (`playwright test`), `check` (`lint && typecheck && test`), `db:types` (`supabase gen types typescript --local > src/lib/supabase/database.types.ts`). Path alias `@/*` → `src/*`.

- [ ] **Step 1: Scaffold into a temp folder and move the files in.** The repo root already contains `docs/` and `.gitignore`, so `create-next-app` would refuse it. Run `npx create-next-app@latest .tmp-app --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm`, move the contents into the repo root, merge `.gitignore`, then delete `.tmp-app`.
- [ ] **Step 2: Add dev tooling:** `npm i -D vitest @playwright/test supabase` and `npx playwright install chromium`. In `vitest.config.ts`, set `include: ["tests/unit/**/*.test.ts"]` and resolve the `@` alias. In `playwright.config.ts`, set `testDir: "e2e"`, `baseURL: "http://localhost:3000"`, and `webServer: { command: "npm run dev", url: "http://localhost:3000/en", reuseExistingServer: true }`.
- [ ] **Step 3: Add the scripts** listed under Interfaces, `.nvmrc` = `22`, and `.env.example` with these names: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`, `RESEND_API_KEY`, `EMAIL_FROM`.
- [ ] **Step 4: Verify.** Run `npm run check && npm run build`. Expected: lint and typecheck clean, Vitest reports "No test files found" (with `passWithNoTests: true` set in the config), and the build succeeds.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "chore: scaffold Next.js app with test tooling"`

---

### Task 2: Local Supabase and core schema

**Files:**
- Create: `supabase/config.toml` (via `npx supabase init`), `supabase/migrations/20261116000100_core_schema.sql`, `supabase/tests/000-helpers.sql`, `supabase/tests/010-schema.test.sql`

**Interfaces:**
- Produces tables (all `public`, all `uuid` ids `default gen_random_uuid()`, all `created_at timestamptz not null default now()`):
  - `profiles(id uuid pk → auth.users on delete cascade, full_name text check (char_length(full_name) <= 120))`
  - `agencies(id, name text not null check (char_length(btrim(name)) between 1 and 120), country text check (country ~ '^[A-Z]{2}$'), created_by uuid not null → auth.users, updated_at)`
  - `agency_members(agency_id → agencies on delete cascade, user_id → auth.users on delete cascade, role text not null check (role in ('owner','admin','strategist','viewer')), joined_at, primary key(agency_id, user_id))`
  - `user_preferences(user_id pk → auth.users on delete cascade, locale text not null default 'en' check (locale in ('en','ar')), theme text not null default 'dark' check (theme in ('dark','light')), last_agency_id uuid → agencies on delete set null, updated_at)`
  - `invitations(id, agency_id → agencies on delete cascade, email text not null check (email = lower(btrim(email))), role text not null check (role in ('admin','strategist','viewer')), token uuid not null unique default gen_random_uuid(), expires_at timestamptz not null default now() + interval '7 days', accepted_at, accepted_by uuid, revoked_at, created_by uuid not null)`, plus a partial unique index on `(agency_id, email) where accepted_at is null and revoked_at is null`
  - `clients(id, agency_id → agencies on delete cascade, name text not null check (char_length(btrim(name)) between 1 and 160), website text, created_by uuid not null, updated_at)`
  - `client_members(client_id → clients on delete cascade, user_id → auth.users on delete cascade, agency_id → agencies, primary key(client_id, user_id))`
  - `support_grants(id, client_id → clients on delete cascade, agency_id → agencies, grantee_id → auth.users, granted_by → auth.users, expires_at timestamptz not null, revoked_at, check (expires_at <= created_at + interval '7 days'))`
  - `platform_admins(user_id pk → auth.users on delete cascade)`
  - `audit_events(id bigint generated always as identity pk, agency_id uuid, actor_id uuid, action text not null, target_type text, target_id text, outcome text not null default 'allowed', metadata jsonb not null default '{}')`
- Triggers: `handle_new_user` (after insert on `auth.users`: insert `profiles` with `full_name` from `raw_user_meta_data->>'full_name'`, and insert default `user_preferences`). `touch_updated_at` on tables with `updated_at`. `prevent_agency_move` (before update on `clients`, `client_members`, `support_grants`: raises `GP:not_allowed` if `agency_id` changes). `client_members_consistency` and `support_grants_consistency` (before insert or update: `agency_id` must equal the client's agency, and for `client_members` the user must be a member of that agency, else `GP:invalid_input`).
- Grants: `revoke all on all tables in schema public from anon, authenticated`, then grant only what the policies in Task 3 use (`select` broadly; `update` on `clients`, `profiles`, `user_preferences`; `delete` on `clients`). RLS is enabled on every table.
- Test helpers (`supabase/tests/000-helpers.sql`, no `begin/rollback`, so they persist for the later files; `create schema if not exists tests`):
  - `tests.create_user(_email text, _confirmed boolean default true, _full_name text default null) returns uuid`: inserts into `auth.users` (`instance_id '00000000-0000-0000-0000-000000000000'`, `aud`/`role` `'authenticated'`, `email_confirmed_at` = `now()` or null).
  - `tests.authenticate_as(_user uuid) returns void`: `set_config('role','authenticated',true)` plus `set_config('request.jwt.claims', json_build_object('sub',_user,'role','authenticated')::text, true)`.
  - `tests.authenticate_anon() returns void` and `tests.clear_authentication() returns void` (back to `postgres`).

- [ ] **Step 1: Init and configure.** Run `npx supabase init`. In `config.toml`, set `project_id = "growpin"`, `[auth] site_url = "http://localhost:3000"`, `additional_redirect_urls = ["http://localhost:3000/auth/callback"]`, `minimum_password_length = 8`. Keep `[auth.email] enable_confirmations = false` locally, with the comment `# production: true`.
- [ ] **Step 2: Write the failing schema test** in `supabase/tests/010-schema.test.sql` (`begin; select plan(n); … select * from finish(); rollback;`):

```sql
select has_table('public', t, t) from unnest(array['profiles','agencies','agency_members','user_preferences','invitations','clients','client_members','support_grants','platform_admins','audit_events']) t;
select is_empty($$ select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity $$, 'RLS enabled on every public table');
select tests.create_user('new@x.com', true, 'Sara') as uid \gset
select results_eq($$ select full_name from profiles where id = :'uid' $$, $$ values ('Sara'::text) $$);
select results_eq($$ select locale, theme from user_preferences where user_id = :'uid' $$, $$ values ('en'::text,'dark'::text) $$);
-- moving a client to another agency is rejected
select throws_ok($$ update clients set agency_id = '<other agency>' where id = '<client>' $$, 'GP:not_allowed');
-- assigning a non-member to a client is rejected
select throws_ok($$ insert into client_members(client_id,user_id,agency_id) values ('<client>','<outsider>','<agency>') $$, 'GP:invalid_input');
```

(Set up the agency, client and outsider rows inline as `postgres` before the last two assertions.)
- [ ] **Step 3: Run it to verify it fails:** `npx supabase start && npx supabase test db`. Expected: FAIL (tables missing).
- [ ] **Step 4: Write `20261116000100_core_schema.sql`** with the tables, triggers and grants above. All functions are `set search_path = ''` with schema-qualified names.
- [ ] **Step 5: Run again:** `npx supabase db reset && npx supabase test db`. Expected: `010-schema` PASS.
- [ ] **Step 6: Generate types:** `npm run db:types`. Expected: `src/lib/supabase/database.types.ts` contains `agencies`.
- [ ] **Step 7: Commit:** `git commit -am "feat(db): core schema, triggers and test helpers"` (add the new files first).

---

### Task 3: Access helpers and RLS policies

**Files:**
- Create: `supabase/migrations/20261116000200_access_helpers.sql`, `supabase/migrations/20261116000300_rls_policies.sql`, `supabase/tests/020-isolation.test.sql`

**Interfaces:**
- Produces (all `stable security definer set search_path = ''`, `execute` revoked from `public` and `anon`, granted to `authenticated`):
  - `agency_role(_agency uuid) returns text`: the caller's role or null.
  - `is_agency_member(_agency uuid) returns boolean`
  - `is_agency_manager(_agency uuid) returns boolean`: owner or admin.
  - `can_write_in_agency(_agency uuid) returns boolean`: owner, admin or strategist.
  - `can_access_client(_client uuid) returns boolean`: (a) the caller is a manager of the client's agency, OR (b) the caller is a member of the agency **and** has a `client_members` row, OR (c) the caller has a `support_grants` row for the client with `revoked_at is null and expires_at > now()`.
  - `can_edit_client(_client uuid) returns boolean`: (a) or (b) above, **not** (c), and the role is owner, admin or strategist.
  - `is_platform_admin() returns boolean`: not used by any policy in this milestone. Platform admins get no data access.
- Policies:
  - `profiles`: select own row or rows of users who share an agency with the caller. Update own row.
  - `user_preferences`: select and update own row. `with check (last_agency_id is null or is_agency_member(last_agency_id))`.
  - `agencies` and `agency_members`: select where `is_agency_member(agency_id)`.
  - `invitations` and `audit_events`: select where `is_agency_manager(agency_id)`.
  - `clients`: select `can_access_client(id)`, update `can_edit_client(id)`, delete `is_agency_manager(agency_id)`.
  - `client_members`: select `can_access_client(client_id)`.
  - `support_grants`: select where `is_agency_manager(agency_id) or grantee_id = auth.uid()`.
  - `platform_admins`: select own row.
  - No insert, update or delete policies beyond these. Those operations go through Task 4 RPCs.

- [ ] **Step 1: Write the failing isolation test** `020-isolation.test.sql`. Build the fixture as `postgres` with direct inserts:
  - agency **A**: `ownerA`, `adminA`, `stratA1` (assigned to `clientA1`), `stratA2` (assigned to nothing), `viewerA` (assigned to `clientA1`); clients `clientA1` and `clientA2`; one pending invitation.
  - agency **B**: `ownerB`, `clientB1`.
  - `support` (a member of no agency) with an active grant on `clientA1`, plus `support2` with an expired grant and `support3` with a revoked grant.

  Assertions, each preceded by `tests.authenticate_as(...)`:

```sql
-- cross-agency
as ownerB: is_empty(select from agencies where id=A), is_empty(agency_members where agency_id=A),
           is_empty(clients where agency_id=A), is_empty(invitations where agency_id=A), is_empty(audit_events where agency_id=A)
-- assignment
as stratA2: results_eq(select count(*) from agencies, 1); is_empty(select from clients)
as stratA1: results_eq(select id from clients, values clientA1)
as adminA:  results_eq(select count(*) from clients, 2); isnt_empty(select from invitations)
as stratA1: is_empty(select from invitations)
-- write rights
as viewerA: results_eq(with u as (update clients set name='x' where id=clientA1 returning 1) select count(*) from u, 0)
as stratA1: results_eq(same update, 1)
as stratA1: throws_ok(insert into agency_members ...)          -- 42501
as ownerA:  throws_ok(insert into agency_members ...)          -- 42501, RPC only
-- support access is read-only and time-bound
as support:  results_eq(select id from clients, values clientA1); results_eq(update clientA1 ..., 0)
as support2: is_empty(select from clients)    -- expired
as support3: is_empty(select from clients)    -- revoked
-- preferences
as ownerA: throws_ok(update user_preferences set last_agency_id = B where user_id = ownerA)   -- check violation
as ownerA: results_eq(update user_preferences set theme='light' where user_id = ownerB returning 1 → count, 0)
-- anonymous
authenticate_anon(): is_empty for every public table
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL on `020-isolation`.
- [ ] **Step 3: Write both migrations** with the helpers and policies above.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: all PASS.
- [ ] **Step 5: Commit:** `git add supabase && git commit -m "feat(db): access helpers and RLS isolation"`

---

### Task 4: Mutation RPCs and audit log

**Files:**
- Create: `supabase/migrations/20261116000400_rpcs.sql`, `supabase/tests/030-rpcs.test.sql`

**Interfaces:**
- Produces (all `security definer set search_path = ''`; each raises `GP:not_authenticated` when `auth.uid()` is null; each writes one `audit_events` row on success via the internal `private.log_audit(_agency uuid, _action text, _target_type text, _target_id text, _metadata jsonb default '{}')`, which lives in a `private` schema not exposed to the API):
  - `create_agency(_name text, _country text default null) returns uuid`: inserts the agency, adds the caller as `owner`, sets the caller's `last_agency_id`. Audit `agency.created`.
  - `update_agency(_agency uuid, _name text, _country text) returns void`: managers only. Audit `agency.updated`.
  - `invite_member(_agency uuid, _email text, _role text) returns table(invitation_id uuid, token uuid)`: managers only. `_role = 'admin'` requires an owner caller. Normalizes the email to `lower(btrim(_email))` and checks it against `^[^\s@]+@[^\s@]+\.[^\s@]+$`, length ≤ 254. Raises `GP:already_member` if the email belongs to an existing member. Revokes any pending invitation for the same agency and email first. Audit `invitation.created`.
  - `revoke_invitation(_invitation uuid) returns void`: managers only; sets `revoked_at`. Audit `invitation.revoked`.
  - `invitation_preview(_token uuid) returns table(agency_name text, role text, status text)`: `status ∈ ('valid','expired','used','revoked')`, zero rows for an unknown token. **Granted to `anon` and `authenticated`.** No audit.
  - `accept_invitation(_token uuid) returns uuid`: returns the agency id. Rules: the caller's `auth.users.email_confirmed_at` must be non-null, else `GP:email_unconfirmed`. The caller's `lower(btrim(email))` must equal the invitation email, else `GP:invitation_email_mismatch`. If already accepted **by this caller**, return the agency id (idempotent). If accepted by someone else, revoked or expired, raise `GP:invitation_invalid`. If the caller is already a member, keep the existing role unchanged and mark the invitation accepted. Otherwise insert the member with the invited role. Always set `last_agency_id`. Lock the invitation row (`for update`). Audit `invitation.accepted`.
  - `change_member_role(_agency uuid, _user uuid, _role text) returns void`: the caller must be a manager. An admin may change only `strategist`/`viewer` members, to `strategist`/`viewer`. An owner may set any role, including `owner`. Demoting the last owner raises `GP:last_owner`. Audit `member.role_changed` with `{from, to}`.
  - `remove_member(_agency uuid, _user uuid) returns void`: allowed for managers (same admin limits as above), or when `_user = auth.uid()` (leaving). Removing the last owner raises `GP:last_owner`. Also deletes that user's `client_members` rows in the agency. Audit `member.removed`.
  - `agency_team(_agency uuid) returns table(user_id uuid, email text, full_name text, role text, joined_at timestamptz)`: members only, else `GP:not_allowed`.
  - `create_client(_agency uuid, _name text, _website text default null) returns uuid`: requires `can_write_in_agency`. `_website` must be null or match `^https?://`. Assigns the creator in `client_members`. Audit `client.created`.
  - `set_client_members(_client uuid, _user_ids uuid[]) returns void`: managers of the client's agency only. Every id must be an agency member, else `GP:invalid_input`. Replaces the set. Audit `client.members_set`.
- Known limit, to note in a SQL comment: denied attempts are not audited, because the exception rolls back the insert. That's revisited in milestone 7.

- [ ] **Step 1: Write the failing tests** in `030-rpcs.test.sql`. One assertion per bullet:
  - `create_agency` makes the caller owner, sets `last_agency_id`, and writes an `agency.created` audit row.
  - A strategist calling `invite_member` → `GP:not_allowed`. An admin inviting with role `admin` → `GP:not_allowed`. An owner inviting an admin → OK.
  - `invite_member(A, ' Sara@Agency.com ', 'strategist')` stores `sara@agency.com`. User `sara@agency.com` accepts and becomes a strategist (**Review Focus 1**).
  - Inviting the same email again revokes the first token; accepting the old token → `GP:invitation_invalid`.
  - Accepting with an unconfirmed email → `GP:email_unconfirmed`. With another email → `GP:invitation_email_mismatch`. An expired invitation (set `expires_at` in the past as postgres) → `GP:invitation_invalid`.
  - Accepting the same token twice as the same user returns the same agency id, with no error and no duplicate row (**Review Focus 2**).
  - An existing `admin` accepting a `viewer` invitation stays `admin` (**Review Focus 2**).
  - `invitation_preview` as anon returns `('A name','strategist','valid')`. After revoke it returns `status='revoked'`. An unknown token returns zero rows.
  - Demoting or removing the only owner → `GP:last_owner`. With two owners, demoting one works.
  - An admin changing an admin's role → `GP:not_allowed`. An admin changing a strategist to viewer → OK, and the audit row has metadata `{"from":"strategist","to":"viewer"}`.
  - `remove_member` on self (leave) works for a strategist and deletes their `client_members` rows in that agency.
  - A viewer calling `create_client` → `GP:not_allowed`. A strategist's `create_client` assigns the creator, so the strategist can select the new client. `_website = 'ftp://x'` → `GP:invalid_input`.
  - `set_client_members` with a user from agency B → `GP:invalid_input`. As a strategist → `GP:not_allowed`.
  - `agency_team` as a non-member → `GP:not_allowed`. As a member it returns emails.
  - Calling any RPC as anon (except `invitation_preview`) → permission denied.
- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL on `030-rpcs`.
- [ ] **Step 3: Write `20261116000400_rpcs.sql`** with the functions above.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db && npm run db:types`. Expected: all PASS, and the types include the `Functions` entries.
- [ ] **Step 5: Commit:** `git add supabase src/lib/supabase/database.types.ts && git commit -m "feat(db): agency, invitation, member and client RPCs with audit"`

---

### Task 5: Languages, right-to-left layout and themes

**Files:**
- Create: `src/i18n/routing.ts`, `src/i18n/request.ts`, `src/i18n/navigation.ts`, `src/proxy.ts`, `src/lib/i18n/direction.ts`, `messages/en.json`, `messages/ar.json`, `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`, `src/components/theme-toggle.tsx`, `src/components/locale-switch.tsx`, `tests/unit/messages.test.ts`, `tests/unit/direction.test.ts`, `tests/unit/logical-css.test.ts`, `e2e/locale-theme.spec.ts`
- Modify: `src/app/globals.css`, `src/app/layout.tsx` (remove it or make it a pass-through; `[locale]/layout.tsx` owns `<html>`)

**Interfaces:**
- Produces:
  - `routing = defineRouting({ locales: ['en','ar'], defaultLocale: 'en', localePrefix: 'always' })`, `type Locale = 'en' | 'ar'`
  - `Link`, `redirect`, `usePathname`, `useRouter` from `@/i18n/navigation`
  - `getDirection(locale: Locale): 'ltr' | 'rtl'`
  - Root providers in `[locale]/layout.tsx`: `<html lang={locale} dir={getDirection(locale)} suppressHydrationWarning>`, `ThemeProvider` (next-themes, `attribute="class"`, `defaultTheme="dark"`, `enableSystem={false}`, `themes={['dark','light']}`), `NextIntlClientProvider`, Radix `DirectionProvider dir=…`
  - Fonts via `next/font/google`: **Manrope** (Latin) and **IBM Plex Sans Arabic** (Arabic). For `lang="ar"` the Arabic font comes first in the stack.
  - CSS tokens in `globals.css` (shadcn variable names). `.dark` is the default and `.light` the alternative: `--primary: #F5EF42`, `--primary-foreground: #111111`. Dark: `--background: #0E0F10`, `--card: #1C1D20`, `--sidebar: #0E0F10`, `--border: #2A2C30`. Light: `--background: #FFFFFF`, `--card: #FFFFFF`, `--sidebar: #F7F7F5`, `--border: #E5E7EB`.
  - Message namespaces used by later tasks: `common`, `auth`, `nav`, `home`, `agency`, `team`, `clients`, `settings`, `invite`, `errors` (one key per `GP:` code plus `unknown`), `soon`.

- [ ] **Step 1: Write the failing unit tests:**

```ts
// tests/unit/messages.test.ts
it("ar and en have identical key sets", () => expect(flatKeys(ar).sort()).toEqual(flatKeys(en).sort()));
it("no empty strings", () => expect(flatValues(en).concat(flatValues(ar)).filter(v => !v.trim())).toEqual([]));
// tests/unit/direction.test.ts
expect(getDirection("ar")).toBe("rtl"); expect(getDirection("en")).toBe("ltr");
// tests/unit/logical-css.test.ts — scans every src/**/*.tsx (including components/ui)
const PHYSICAL = /(?<![\w-])-?(ml|mr|pl|pr|left|right|text-left|text-right|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|border-l|border-r)-/;
expect(offenders).toEqual([]);   // offenders = "file:line: token"
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL (modules and messages missing).
- [ ] **Step 3: Implement** routing, `request.ts` (loads `messages/${locale}.json`), the proxy (next-intl middleware only for now; matcher excludes `api`, `auth`, `_next` and files), the layout with providers and fonts, the token CSS, and the public landing page (GrowPin wordmark, tagline, Sign in / Sign up links, theme toggle, locale switch). Run `npx shadcn@latest init`, then add `button`, `input`, `label`, `card`, `dropdown-menu`, `dialog`, `select`, `sheet`, `avatar`, `badge`, `table`, `sonner`, `separator`, `tooltip`, `form`. Convert any physical classes in them to logical ones until `logical-css.test.ts` passes.
- [ ] **Step 4: Write the e2e test** `e2e/locale-theme.spec.ts`: `/ar` has `html[dir=rtl][lang=ar]`; `/en` has `dir=ltr`; first visit has `html.dark`; clicking the theme toggle gives `html.light`, which survives a reload; the locale switch on `/en` navigates to `/ar` on the same path.
- [ ] **Step 5: Run** `npm test && npm run e2e -- locale-theme`. Expected: PASS.
- [ ] **Step 6: Commit:** `git add -A && git commit -m "feat: i18n with RTL, dark/light themes, design tokens"`

---

### Task 6: Authentication

**Files:**
- Create: `src/lib/supabase/server.ts`, `src/lib/supabase/browser.ts`, `src/lib/supabase/proxy.ts`, `src/lib/errors.ts`, `src/lib/auth/safe-next.ts`, `src/lib/auth/actions.ts`, `src/lib/auth/require-user.ts`, `src/app/auth/callback/route.ts`, `src/app/[locale]/(auth)/sign-in/page.tsx`, `src/app/[locale]/(auth)/sign-up/page.tsx`, `tests/unit/safe-next.test.ts`, `tests/unit/errors.test.ts`, `e2e/helpers.ts`, `e2e/auth.spec.ts`
- Modify: `src/proxy.ts` (chain `updateSession` after the next-intl middleware, keeping its cookies)

**Interfaces:**
- Produces:
  - `createSupabaseServerClient(): Promise<SupabaseClient<Database>>`: cookie-based, for server components and actions.
  - `createSupabaseBrowserClient(): SupabaseClient<Database>`
  - `updateSession(request: NextRequest, response: NextResponse): Promise<NextResponse>`: refreshes auth cookies.
  - `type ErrorCode = 'not_authenticated'|'not_allowed'|'invalid_input'|'not_found'|'already_member'|'invitation_invalid'|'invitation_email_mismatch'|'email_unconfirmed'|'last_owner'|'invalid_credentials'|'email_taken'|'weak_password'|'unknown'`, and `toErrorCode(e: unknown): ErrorCode`, which parses `GP:<code>` from Postgres error messages and maps Supabase Auth errors by their `code` field (`invalid_credentials`, `user_already_exists` → `email_taken`, `weak_password`).
  - `type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: ErrorCode }`: the return shape of every server action in this milestone.
  - `safeNextPath(next: string | null | undefined, fallback: string): string`
  - `requireUser(locale: Locale): Promise<{ user: User; supabase: SupabaseClient<Database> }>`: redirects to `/${locale}/sign-in?next=<current path>` when signed out.
  - Server actions: `signUp(locale, formData: {fullName, email, password, next?}) : Promise<ActionResult>`, `signIn(locale, formData: {email, password, next?})`, `signOut(locale)`, `signInWithGoogle(locale, next?)`. On success, sign-up and sign-in redirect to `safeNextPath(next, '/' + preferredLocale + '/app')`, where `preferredLocale` comes from `user_preferences.locale`.
  - `e2e/helpers.ts`: `uniqueEmail(prefix): string`, `signUp(page, {name, email, password, locale})`, `signIn(page, …)`, `signOut(page)`.

- [ ] **Step 1: Write the failing unit tests:**

```ts
// safe-next
expect(safeNextPath("/en/app/123", "/en/app")).toBe("/en/app/123");
for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "", null, undefined, "en/app"])
  expect(safeNextPath(bad as any, "/en/app")).toBe("/en/app");        // Review Focus 4
// errors
expect(toErrorCode({ message: "GP:last_owner" })).toBe("last_owner");
expect(toErrorCode({ code: "invalid_credentials" })).toBe("invalid_credentials");
expect(toErrorCode({ code: "user_already_exists" })).toBe("email_taken");
expect(toErrorCode(new Error("boom"))).toBe("unknown");
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the clients, proxy session refresh, actions, callback route (`exchangeCodeForSession(code)`, then redirect to `safeNextPath(next, …)`) and pages. The forms show translated `errors.*` messages. The sign-up form collects full name, email and password (min 8). The Google button renders only when `process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === 'true'`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Write `e2e/auth.spec.ts`:**
  - Sign-up with a unique email lands on `/en/app/new-agency`.
  - Sign out, then sign in, lands on the same page.
  - A wrong password shows `errors.invalid_credentials` text.
  - Signed out, visiting `/en/app` redirects to `/en/sign-in?next=%2Fen%2Fapp`.
  - `/en/sign-in?next=https://evil.com`, after sign-in, stays on the site.
- [ ] **Step 6: Run** `npm run e2e -- auth`. Expected: PASS. (`/en/app/new-agency` comes from Task 7. Until then, assert the URL starts with `/en/app`, then tighten the assertion in Task 7.)
- [ ] **Step 7: Commit:** `git add -A && git commit -m "feat: email/password and Google auth with safe redirects"`

---

### Task 7: Agency onboarding and app shell

**Files:**
- Create: `src/lib/agency/landing.ts`, `src/lib/agency/queries.ts`, `src/lib/agency/actions.ts`, `src/lib/agency/permissions.ts`, `src/app/[locale]/app/page.tsx`, `src/app/[locale]/app/new-agency/page.tsx`, `src/app/[locale]/app/[agencyId]/layout.tsx`, `src/app/[locale]/app/[agencyId]/page.tsx`, `src/app/[locale]/app/[agencyId]/{deliverables,runs,brand-kit,billing}/page.tsx`, `src/components/app-shell/{sidebar,agency-switcher,user-menu,coming-soon}.tsx`, `tests/unit/landing.test.ts`, `tests/unit/permissions.test.ts`, `e2e/shell.spec.ts`

**Interfaces:**
- Consumes: `create_agency` RPC, the RLS reads from Task 3, `requireUser`, `ActionResult`, `toErrorCode`.
- Produces:
  - `resolveLandingPath(input: { locale: Locale; lastAgencyId: string | null; agencyIds: string[] }): string` returns `/${locale}/app/${lastAgencyId}` if `lastAgencyId` is in `agencyIds`, else `/${locale}/app/${agencyIds[0]}` if any exist, else `/${locale}/app/new-agency`.
  - `type AgencyRole = 'owner'|'admin'|'strategist'|'viewer'`. This file mirrors the SQL rules for UI decisions only; the database stays authoritative:
    - `isManager(r)`: owner or admin.
    - `canWrite(r)`: owner, admin or strategist.
    - `invitableRoles(actor)`: owner → `['admin','strategist','viewer']`; admin → `['strategist','viewer']`; others → `[]`.
    - `canChangeMember(actor, target)`: owner → true; admin → `target ∈ {strategist, viewer}`; others → false.
    - `assignableRoles(actor)`: owner → all four; admin → `['strategist','viewer']`; others → `[]`.
  - `getMyAgencies(): Promise<{ id: string; name: string; role: AgencyRole }[]>`
  - `getMembership(agencyId: string): Promise<{ agency: { id: string; name: string; country: string | null }; role: AgencyRole } | null>`
  - `createAgencyAction(locale, formData: { name: string; country?: string }): Promise<ActionResult<{ agencyId: string }>>`, which then redirects to the agency home.
  - The `[agencyId]/layout.tsx` guard: if `getMembership` returns null, render a translated "You don't have access to this agency" panel with a link to `/${locale}/app`. Never throw. If the membership exists, update `user_preferences.last_agency_id`.
  - `NAV_ITEMS: { key: 'home'|'clients'|'deliverables'|'runs'|'brandKit'|'team'|'billing'|'settings'; segment: string; icon: LucideIcon; available: boolean }[]`. Only home, clients, team and settings have `available: true`. The others route to `<ComingSoon section=… />`.
  - Home page: agency name; **Clients** and **Team members** counts; a "Getting started" checklist (agency created ✓; invite your team → team page; add your first client → clients/new), with items checked from real counts.
  - Sidebar: brand mark, agency switcher (lists `getMyAgencies()`, plus "Create agency"), nav, and user menu (name, theme toggle, language switch, sign out). Under `md`, the sidebar becomes a `Sheet` opened from a top bar button.

- [ ] **Step 1: Write the failing unit tests:**

```ts
expect(resolveLandingPath({ locale:"en", lastAgencyId:"b", agencyIds:["a","b"] })).toBe("/en/app/b");
expect(resolveLandingPath({ locale:"ar", lastAgencyId:"gone", agencyIds:["a"] })).toBe("/ar/app/a");   // Review Focus 3
expect(resolveLandingPath({ locale:"en", lastAgencyId:null, agencyIds:[] })).toBe("/en/app/new-agency");
expect(invitableRoles("admin")).toEqual(["strategist","viewer"]);
expect(invitableRoles("strategist")).toEqual([]);
expect(canChangeMember("admin","admin")).toBe(false);
expect(canChangeMember("owner","admin")).toBe(true);
expect(assignableRoles("owner")).toEqual(["owner","admin","strategist","viewer"]);
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the modules, pages, guard and shell above. Use `next-intl` keys for every label, and logical classes only.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Write `e2e/shell.spec.ts`:**
  - A new user creates agency "Nile Digital" with country `EG` and lands on `/en/app/<uuid>`, which shows "Nile Digital" with Clients 0 and Team members 1.
  - Clicking "Runs" shows the coming-soon panel.
  - On `/ar/app/<uuid>` the sidebar's bounding box `x` is more than half the viewport width (**Review Focus 5**), and on `/en` it is less.
  - `/en/app/00000000-0000-0000-0000-000000000000` shows the no-access panel.
  - A user with two agencies can switch between them with the agency switcher, and `/en/app` then lands on the last one used.
  - Also tighten the `auth.spec.ts` assertion to `/en/app/new-agency`.
- [ ] **Step 6: Run** `npm run e2e -- shell auth`. Expected: PASS.
- [ ] **Step 7: Commit:** `git add -A && git commit -m "feat: agency onboarding, app shell and landing logic"`

---

### Task 8: Team management and invitations

**Files:**
- Create: `src/lib/team/actions.ts`, `src/lib/email/invitation-template.ts`, `src/lib/email/send-invitation.ts`, `src/app/[locale]/app/[agencyId]/team/page.tsx`, `src/components/team/{member-list,invite-dialog,role-select,pending-invitations}.tsx`, `src/app/[locale]/invite/[token]/page.tsx`, `tests/unit/invitation-template.test.ts`, `e2e/team.spec.ts`

**Interfaces:**
- Consumes: the RPCs `invite_member`, `revoke_invitation`, `invitation_preview`, `accept_invitation`, `change_member_role`, `remove_member`, `agency_team`; `permissions.ts`; `safeNextPath`.
- Produces:
  - `inviteMemberAction(locale, agencyId, { email, role }): Promise<ActionResult<{ link: string; emailSent: boolean }>>`, where `link = ${NEXT_PUBLIC_SITE_URL}/${locale}/invite/${token}`.
  - `revokeInvitationAction(locale, agencyId, invitationId)`, `changeRoleAction(locale, agencyId, userId, role)`, `removeMemberAction(locale, agencyId, userId)`: each returns `Promise<ActionResult>` and revalidates the team page. When `removeMemberAction` targets the caller (leaving), it redirects to `/${locale}/app`.
  - `renderInvitationEmail(input: { agencyName: string; inviterName: string; role: 'admin'|'strategist'|'viewer'; link: string; locale: Locale }): { subject: string; html: string; text: string }`. The Arabic version wraps the HTML body in `dir="rtl"`. Copy comes from the message files (`team.inviteEmail.*`).
  - `sendInvitationEmail(input: { to: string } & Parameters<typeof renderInvitationEmail>[0]): Promise<{ sent: boolean }>`: returns `{ sent: false }` without throwing when `RESEND_API_KEY` or `EMAIL_FROM` is missing. Otherwise it sends through Resend.
  - Team page: a member table (name, email, role, joined date). Role select and remove buttons are shown only when `canChangeMember(myRole, member.role)`. A "Leave agency" option appears for yourself. The pending invitations list (managers only) has copy-link and revoke actions. The invite dialog's role options are `invitableRoles(myRole)`. After inviting, the dialog shows the link with a copy button and says whether the email was sent.
  - Invite page `/[locale]/invite/[token]`: calls `invitation_preview` and shows "Join {agency} as {role}" or a translated status message (`expired`/`used`/`revoked`/unknown). Signed out: Sign in and Sign up buttons carrying `?next=/{locale}/invite/{token}`. Signed in: an "Accept" button calls `accept_invitation` and redirects to `/${locale}/app/${agencyId}`. Errors show `errors.<code>` (for example a mismatch shows which account you're signed in as, plus a sign-out button).

- [ ] **Step 1: Write the failing unit test:**

```ts
const en = renderInvitationEmail({ agencyName:"Nile Digital", inviterName:"Sara", role:"strategist", link:"http://x/en/invite/t", locale:"en" });
expect(en.html).toContain("http://x/en/invite/t"); expect(en.text).toContain("Nile Digital"); expect(en.subject).toContain("Nile Digital");
const ar = renderInvitationEmail({ ...same, locale:"ar", link:"http://x/ar/invite/t" });
expect(ar.html).toContain('dir="rtl"'); expect(ar.html).toContain("http://x/ar/invite/t");
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the actions, email modules, team page components and invite page.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Write `e2e/team.spec.ts`,** using two browser contexts (owner and invitee):
  - The owner invites `uniqueEmail('inv')` as Strategist, typed in mixed case with spaces (**Review Focus 1**), and reads the link from the dialog.
  - The invitee opens the link signed out, sees "Join Nile Digital as Strategist", clicks Sign up (the `next` carries through), signs up with the lowercase email, returns to the invite page, accepts, and lands on the agency home.
  - The invitee opens the same link again and sees the "used" status or is sent to the agency (**Review Focus 2**).
  - A third user signed in with another email who opens a fresh invite sees the mismatch error.
  - The owner changes the invitee to Viewer, and the invitee's team page then shows no invite button.
  - The owner removes the invitee. The invitee reloads the agency URL and sees the no-access panel (**Review Focus 3**), and `/en/app` takes them to `new-agency`.
  - The owner revokes a pending invitation, and opening its link shows "revoked".
- [ ] **Step 6: Run** `npm run e2e -- team`. Expected: PASS.
- [ ] **Step 7: Commit:** `git add -A && git commit -m "feat: team roles, invitations and invite acceptance"`

---

### Task 9: Clients (minimal) and client assignment

**Files:**
- Create: `src/lib/clients/schema.ts`, `src/lib/clients/queries.ts`, `src/lib/clients/actions.ts`, `src/app/[locale]/app/[agencyId]/clients/page.tsx`, `src/app/[locale]/app/[agencyId]/clients/new/page.tsx`, `src/app/[locale]/app/[agencyId]/clients/[clientId]/page.tsx`, `src/components/clients/{client-table,client-form,assign-members-dialog}.tsx`, `tests/unit/client-schema.test.ts`, `e2e/clients.spec.ts`

**Interfaces:**
- Consumes: the RPCs `create_client`, `set_client_members`, `agency_team`; RLS reads and updates on `clients` and `client_members`; `permissions.ts`.
- Produces:
  - `clientInputSchema = z.object({ name: z.string().trim().min(1).max(160), website: z.string().trim().url().regex(/^https?:\/\//).optional().or(z.literal('')) })`, and `type ClientInput = z.infer<typeof clientInputSchema>`. An empty website maps to null.
  - `listClients(agencyId): Promise<{ id; name; website; members: { userId; fullName }[] }[]>`, `getClient(clientId): Promise<{ id; agencyId; name; website; members } | null>`
  - `createClientAction(locale, agencyId, input: ClientInput): Promise<ActionResult<{ clientId: string }>>`, which redirects to the client page. `updateClientAction(locale, clientId, input): Promise<ActionResult>` (a direct RLS update). `setClientMembersAction(locale, clientId, userIds: string[]): Promise<ActionResult>`.
  - Clients list: name, website and assigned member avatars. "New client" shows only if `canWrite(role)`. Viewers and unassigned strategists see only the clients RLS returns. An empty state invites adding the first client.
  - Client page: name, website, members, an edit form (if `canWrite`), and "Assign team" (if `isManager`). A note says the full profile and data uploads arrive in the next release (`clients.profileComingSoon`). `getClient` returning null renders the translated not-found panel.
  - `clients/new` for a viewer renders the not-allowed panel. It never shows the form.

- [ ] **Step 1: Write the failing unit test:**

```ts
expect(clientInputSchema.safeParse({ name: "  Nile Dental  ", website: "" }).success).toBe(true);
expect(clientInputSchema.parse({ name: " Nile Dental ", website: "" }).name).toBe("Nile Dental");
expect(clientInputSchema.safeParse({ name: "", website: "" }).success).toBe(false);
expect(clientInputSchema.safeParse({ name: "x", website: "ftp://x.com" }).success).toBe(false);
expect(clientInputSchema.safeParse({ name: "x".repeat(161) }).success).toBe(false);
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, queries, actions, pages and components.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Write `e2e/clients.spec.ts`:**
  - The owner creates "Nile Dental" (`https://niledental.example`) and "Cairo Fit", invites and gets acceptance from a strategist and a viewer (reuse helpers from `team.spec`), and assigns the strategist to "Nile Dental" only.
  - The strategist's list shows only "Nile Dental", and opening the "Cairo Fit" URL shows not-found.
  - The viewer, once assigned to "Nile Dental", sees it with no edit form and no "New client" button, and `/clients/new` shows not-allowed.
  - The strategist creates "Bake Co" and sees it, because the creator is auto-assigned.
  - The home page's Clients count shows 3 for the owner.
- [ ] **Step 6: Run** `npm run e2e -- clients`. Expected: PASS.
- [ ] **Step 7: Commit:** `git add -A && git commit -m "feat: clients with member assignment"`

---

### Task 10: Settings and saved preferences

**Files:**
- Create: `src/lib/prefs/actions.ts`, `src/components/theme-sync.tsx`, `src/app/[locale]/app/[agencyId]/settings/page.tsx`, `e2e/settings.spec.ts`
- Modify: `src/components/theme-toggle.tsx` and `src/components/locale-switch.tsx` (persist through the actions when signed in), `src/app/[locale]/app/[agencyId]/layout.tsx` (render `ThemeSync`)

**Interfaces:**
- Consumes: the `update_agency` RPC, `user_preferences` and `profiles` RLS updates.
- Produces:
  - `updatePreferencesAction(input: { locale?: Locale; theme?: 'dark'|'light' }): Promise<ActionResult>`, `updateProfileAction(input: { fullName: string }): Promise<ActionResult>` (1–120 chars after trim), `updateAgencyAction(locale, agencyId, input: { name: string; country?: string }): Promise<ActionResult>`.
  - `<ThemeSync preferred={'dark'|'light'} />`: applies the stored preference once per browser session (a `sessionStorage` flag), so a theme chosen on one device follows the user to the next.
  - Settings page sections:
    - **Agency** (editable for managers, read-only for others): name and country.
    - **Personal**: full name, language and theme.
    - Changing the language saves it and navigates to the same path under the new locale.

- [ ] **Step 1: Write `e2e/settings.spec.ts`:**
  - The owner renames the agency, and the new name shows in the sidebar after reload.
  - A strategist sees the agency fields disabled.
  - Choosing Arabic in Personal navigates to `/ar/app/<id>/settings` with `dir=rtl`. After sign-out, signing in from `/en/sign-in` lands under `/ar/app/…`.
  - Choosing Light, then signing in from a **new browser context**, gives `html.light`.
- [ ] **Step 2: Run** `npm run e2e -- settings`. Expected: FAIL.
- [ ] **Step 3: Implement** the actions, `ThemeSync`, the settings page and the toggle/switch persistence.
- [ ] **Step 4: Run** `npm run e2e -- settings`. Expected: PASS.
- [ ] **Step 5: Commit:** `git add -A && git commit -m "feat: agency settings and saved language/theme preferences"`

---

### Task 11: Full journey, documentation and hosted setup

**Files:**
- Create: `e2e/journey.spec.ts`, `README.md`
- Modify: `.env.example` (comments per variable)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write `e2e/journey.spec.ts`,** parameterized over `['en','ar']`: sign up → create agency → add client → invite a member → member accepts → owner assigns the member to the client → member sees the client → owner switches to light theme. Assert visible headings with the translated strings from `messages/<locale>.json` (import the JSON) rather than hard-coded text.
- [ ] **Step 2: Run the full verification:** `npx supabase db reset && npx supabase test db && npm run check && npm run build && npm run e2e`. Expected: every pgTAP file PASS, lint and typecheck clean, all Vitest and Playwright specs PASS, build succeeds.
- [ ] **Step 3: Write `README.md`** covering:
  - Prerequisites: Node 22, Docker, npm.
  - Local setup: `npm i`, `npx supabase start`, copying the printed URL and anon key into `.env.local`, `npm run dev`.
  - Test commands.
  - Folder map.
  - The architecture rules from Global Constraints, one line each with the "why".
  - **Hosted setup (owner steps):** create a Supabase project in an EU region (`eu-central-1`); `npx supabase link --project-ref <ref>` then `npx supabase db push`; in Auth settings turn **on** email confirmations and set the site URL and redirect URL `<site>/auth/callback`; optionally configure the Google provider and set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`; create a Resend domain and set `RESEND_API_KEY` and `EMAIL_FROM`; create a Vercel project with the same env vars.
- [ ] **Step 4: Commit:** `git add -A && git commit -m "test: full journey e2e in both languages; docs: setup and hosting"`

---

## Out of scope for this milestone (later milestones per the spec)

Client profile fields, uploads and website reading (M2); agents, runs, OpenRouter, Trigger.dev, plans and manual plan grants (M3); reports (M4); brand kit and sharing (M5); payments (M6); the support-access UI, auditing of denied operations, and the security, load and legal work (M7).
