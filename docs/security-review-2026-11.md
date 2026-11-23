# Security review, November 2026 (milestone 7, first pass)

A review of the code and the hosted project by the builder. It is not a penetration test: the
independent test the spec asks for before public launch is still to be booked (see "Owner actions").

## What was checked and what was found

| Area | Check | Result |
|---|---|---|
| Database access | Supabase security advisor on the hosted project | 0 errors. Warnings: see below. |
| Public (no login) surface | Functions the `anon` role can execute | Only `get_shared_report` (needs a 64-hex token), `invitation_preview` (needs an invitation token) and two trigger helpers that cannot be called as functions. Hosted also has Supabase's own `rls_auto_enable`, an event trigger that turns RLS on for new tables: harmless. No `anon` table access. |
| Signed-in surface | 57 `SECURITY DEFINER` functions executable by `authenticated` | Intended (README rule 5 and 10): each checks `auth.uid()` and the caller's role or client access inside, and is covered by pgTAP tests (isolation, roles, non-members). |
| Service-role key | Search of web code and bundles | Only `src/worker/env.ts` and `scripts/` read it (enforced by `tests/unit/service-key-boundary.test.ts`); in production only `worker.env`. |
| Script injection | `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` | None in `src/`. Model and user text is rendered as React text; narratives go through a small Markdown reader that produces React nodes. |
| Uploads | Logos, documents, data files | Type decided by file bytes, not name or MIME; SVG refused; size caps; PDFs scanned for decompression bombs and read in a separate process with a time budget. |
| Server-side fetches | Website reading | Through one guard that refuses private addresses (`src/lib/website/guard.ts`); the test-only allow list is ignored in production. |
| Share links | Token strength, what a visitor receives | 64 hex characters (about 244 bits); the public function returns only the report, brand and client name; no QA, cost or internals; unknown, revoked and expired links look the same; pages are `noindex` and `no-referrer`. |
| PDF rendering | What the browser may reach | Only the website and the storage host; a short-lived internal link, revoked afterwards; the page address (which holds the token) is never logged. |
| Browser protections | Response headers | Added in this pass: content security policy, no framing, `nosniff`, referrer and permissions policies, and HSTS from Caddy. A test fails if a page needs a source the policy blocks. |
| Open redirects | `next` after sign-in | External targets are ignored (e2e test). |

## Fixed in this pass

- **Missing security headers** (no CSP, framing allowed). Now sent on every page.
- **A shared link counted two opens per visit** (the page and its metadata both read it). The read is
  now cached per request, so the open count and "last opened" are right.
- **No way to see a dead worker.** The worker now sends a heartbeat; the admin Monitoring page shows
  its age and queue sizes, and warns when work is stuck.

## Open items for the owner

1. **Leaked-password protection** is off (the advisor's only auth warning). In the Supabase dashboard:
   Authentication, Sign In / Providers, Password security. It may need the Pro plan.
2. **Password rules:** set a minimum length of at least 10 and require mixed characters in the same place.
3. **Independent penetration test** before public launch (spec section 10). Give the tester a staging
   copy, not production. Share this document with them.
4. **Backups:** enable Supabase backups, set up `deploy/backup.sh` and run the restore drill
   (README, "Backups, monitoring and security").
5. **Legal pages** (terms, privacy policy, data processing terms) need your lawyer; they are not
   written by the builder because they bind the company.
6. **Support access** (time-limited, agency-granted, audited, per spec 8) is designed in the database
   (`support_grants`, README rule 7) but has no screen yet.

## Known limits, accepted for now

- The content security policy allows inline scripts and styles, because Next.js inlines a few. A
  nonce-based policy is a later tightening.
- Finished PDFs and old share links are kept until deleted; a retention job is not built.
- The `authenticated` advisor warnings (57) are the RPC design, not a gap; see the table above.
