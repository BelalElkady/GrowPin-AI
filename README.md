# GrowPin

GrowPin is a bilingual (English and Arabic, with full RTL) SaaS for marketing agencies. Milestone 1 delivers the foundation: accounts, agencies, team roles and invitations, clients with member assignment, settings, and saved language and theme preferences. Stack: Next.js 16, React 19, Supabase (Postgres, Auth, RLS), next-intl, Tailwind and shadcn/ui.

## Prerequisites

- Node 22 or newer
- npm
- Docker (for the local Supabase stack)

## Local setup

```bash
npm i
npx supabase start
```

`supabase start` prints the local API URL and anon key (run `npx supabase status` to see them again). Copy `.env.example` to `.env.local` and fill it in:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from npx supabase status>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

Optional: `RESEND_API_KEY` and `EMAIL_FROM` (invitation emails; without them the invite link is shown to copy), and `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` (Google sign-in).

Then start the app:

```bash
npm run dev
```

and open http://localhost:3000.

### Local ports

The local Supabase stack uses non-default ports, because the default 543xx range is inside a Windows excluded port range. They are set in `supabase/config.toml`:

| Service | Port |
| --- | --- |
| API | 55321 |
| Database | 55322 |
| Shadow database | 55320 |
| Studio | 55323 |
| Local email (`local_smtp`) | 55324 |
| Connection pooler | 55329 |

Local email confirmations are **off** so sign-up works instantly. Production must turn them **on** (see Hosted setup).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint (must print zero warnings) |
| `npm run typecheck` | `next typegen && tsc --noEmit` |
| `npm run test` | Vitest unit tests |
| `npm run e2e` | Playwright end-to-end tests against a production build (needs the Supabase stack running) |
| `npm run check` | lint + typecheck + unit tests |
| `npm run db:types` | Regenerate `src/lib/supabase/database.types.ts` from the local database |

E2E tests run against a production build: Playwright runs `npm run build && npm run start` itself, because the dev server compiles on demand and made parallel specs flaky. To run against an already-running server, start one on http://localhost:3000 (for example `npm run build && npm run start`) before `npm run e2e`; it is reused unless `CI` is set. Stop any dev server on port 3000 first, or it will be reused instead.

Database tests (pgTAP) run with `npx supabase test db`. Full verification:

```bash
npx supabase db reset && npx supabase test db && npm run check && npm run build && npm run e2e
```

`db reset` wipes local data. Run all of pgTAP, unit and e2e before committing.

## Folder map

```
messages/                 en.json and ar.json (identical key sets)
supabase/
  config.toml             local stack config
  migrations/             schema, access helpers, RLS policies, RPCs
  tests/                  pgTAP tests
src/
  proxy.ts                next-intl routing + Supabase session refresh
  i18n/                   routing, request config, navigation helpers
  app/[locale]/           pages: landing, auth, invite, app (agency shell,
                          clients, team, settings, coming-soon sections)
  app/auth/callback/      OAuth / email-confirmation callback
  components/             ui (shadcn), app-shell, auth, agency, team,
                          clients, settings, theme and locale controls
  lib/                    supabase clients, auth, agency, team, clients,
                          prefs, email, i18n helpers
e2e/                      Playwright specs and helpers
docs/superpowers/         design spec and implementation plans
```

## Architecture rules

1. Locales are exactly `en` and `ar`; `ar` renders `dir="rtl"` and every page works in both. Why: Arabic-speaking agencies are a core market, not an afterthought.
2. The default theme is dark, with a light theme available; the primary color is GrowPin yellow `#F5EF42` on near-black. Why: one consistent brand across the product.
3. Agency roles are exactly `owner`, `admin`, `strategist`, `viewer`; invitations can grant `admin`, `strategist` or `viewer` (never `owner`); only owners invite or manage admins; an agency always keeps at least one owner. Why: ownership can never be handed out by accident or lost.
4. Invitations expire after 7 days, and accepting one requires a confirmed email equal to the invited email (case- and whitespace-insensitive). Why: a leaked link is useless to anyone else.
5. RLS is enabled on every `public` table, `anon` has no table access, and tables changed by RPCs have no direct write policies. Why: the database enforces access even if app code has a bug.
6. No service-role key in app code in this milestone; secrets stay server-only and only `NEXT_PUBLIC_*` values may reach the browser (BRD BR-04). Why: a leaked bundle must not grant database-wide power.
7. Platform admins get no access to agency client data; support access (`support_grants`) is read-only, time-limited (7 days at most) and revocable, with the table and RLS hook shipped now and the UI in milestone 7. Why: agency client data is confidential, even from us.
8. Every user-visible string goes through next-intl, and `messages/en.json` and `messages/ar.json` have identical key sets. Why: no untranslated or missing text in either language.
9. Styling uses logical direction utilities only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`, `text-end`, `rounded-s`, `rounded-e`, `border-s`, `border-e`), never `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right`, `rounded-l`, `rounded-r`, `border-l`, `border-r`. Why: physical classes break the RTL layout.
10. Database errors raised by RPCs use the message format `GP:<code>`, with codes `not_authenticated`, `not_allowed`, `invalid_input`, `not_found`, `already_member`, `invitation_invalid`, `invitation_email_mismatch`, `email_unconfirmed`, `last_owner`. Why: the app maps stable codes to translated messages instead of parsing prose.
11. Node 22 or newer and npm. Why: the toolchain and CI target a single runtime.

## Hosted setup (owner steps)

1. **Supabase project.** Create a project in an EU region (`eu-central-1`).
2. **Push the schema.**
   ```bash
   npx supabase link --project-ref <ref>
   npx supabase db push
   ```
3. **Auth settings** (Supabase dashboard, Authentication):
   - Turn **on** email confirmations.
   - Set the Site URL to your site, and add the redirect URL `<site>/auth/callback`.
4. **Google sign-in (optional).** Configure the Google provider in Supabase Auth, then set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`.
5. **Email (optional).** Create a Resend domain, then set `RESEND_API_KEY` and `EMAIL_FROM`. Without them invitations still work through the copyable link.
6. **Vercel.** Create a Vercel project with the same env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (from the hosted project's API settings), `NEXT_PUBLIC_SITE_URL` (the production URL), plus the optional ones above. Never add a service-role key.
