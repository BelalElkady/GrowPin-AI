# Milestone 2: Client Knowledge Base Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each client gets a source-labelled profile with a gaps view, private document and data-file uploads (parsed, with personal-data columns masked) and website reading, all isolated by agency and client assignment and usable in English and Arabic.

**Architecture:** Facts are one row per field in `client_facts`, described by a field registry in code (`src/lib/knowledge/fields.ts`) that drives validation, the form and the gaps view. Files go from the browser straight to a private Storage bucket (`client-files`, path `{agency}/{client}/{uuid}.{ext}`), then a server action downloads them with the user's session, parses them and records the result through RPCs. Website reading runs server-side behind an SSRF guard that checks every resolved address at connection time. All writes are `security definer` RPCs; reads go through RLS that reuses `can_access_client`.

**Tech Stack:** Existing M1 stack (Next.js 16, Supabase, next-intl, Zod, Vitest, Playwright, pgTAP) plus: `unpdf` (PDF text), `mammoth` (DOCX), `jszip` (PPTX), `papaparse` (CSV), `exceljs` (XLSX), `node-html-parser` (HTML text), `ipaddr.js` (address ranges), `undici` (fetch Agent with a checked lookup); dev: `pdf-lib` (test fixtures). All pure JS, no native binaries (Vercel).

**Spec:** `docs/superpowers/specs/2026-11-21-m2-client-knowledge-base-design.md` (parent: `docs/superpowers/specs/2026-11-16-growpin-saas-design.md` §7.3).

## Global Constraints

- README architecture rules 1 to 11 hold unchanged: locales `en` and `ar` (`ar` is `dir="rtl"`); RLS on every `public` table, `anon` has no access, RPC-changed tables have no direct write policies; no service-role key in app code; every string through next-intl with identical `en.json`/`ar.json` key sets; logical direction classes only; RPC errors as `GP:<code>`.
- Source labels are exactly: `verified`, `client_provided`, `from_document`, `from_data_file`, `from_website`, `assumption`, `ai_suggestion`, `missing`, `outdated`. Nothing in M2 sets `ai_suggestion`.
- Users may directly set `verified`, `client_provided`, `assumption`, `outdated`, `missing`. `from_document`, `from_data_file`, `from_website` require a reference to an item **of the same client**.
- Reads: anyone with `can_access_client`. Writes: `can_edit_client` (viewers never write).
- File types: documents PDF, DOCX, PPTX, TXT; data files CSV, XLSX. Caps: documents **10 MB**, data files **25 MB** (constants in `src/lib/files/limits.ts`). Data-file kinds: `ad_platform`, `analytics`, `crm`, `other`.
- Website reading: the entered URL plus at most **5** pages in total, same site, `http`/`https` only, public addresses only.
- No AI calls, no AI keys, no OCR, no background workers, no vector or full-text search in M2.
- New `GP:` codes: `file_too_large`, `unsupported_type`, `parse_failed`.
- Before each commit: `npm run check`, `npx supabase test db`, and (for tasks touching UI) `npm run e2e` pass.

## Review Focus

1. **A CSV uploaded on Windows** arrives with MIME `application/vnd.ms-excel`, and a file name in Arabic (`تقرير الحملة.csv`) is not a valid Storage key. Both must upload: the type is decided by extension and the object key is `{uuid}.{ext}`. Tests: Task 5 (`classifyUpload`, `objectPath`) and Task 7 (e2e uploads an Arabic-named CSV).
2. **Ordinary metric columns must not be masked**: `Campaign name`, `Ad set name` and an `Impressions` column holding 8-digit numbers stay visible, while `Email`, `Phone`, `الاسم` and an unlabelled column of `01012345678` values are masked. Test: Task 6.
3. **Deleting a document that a fact cites** must not leave a fact claiming a source that no longer exists; the fact becomes `outdated` with no reference. Test: Task 4 (pgTAP).
4. **A website that redirects to an internal address** (`http://site/ → http://169.254.169.254/`), or a hostname that resolves to `127.0.0.1`, must be refused at every hop, not just the first. Test: Task 8.
5. **A scanned PDF with no text, or a corrupt file,** must end as a visible "could not read" state with the file still listed and deletable, never a stuck "pending" or a crash. Tests: Task 5 (parser errors) and Task 7 (e2e with a corrupt `.docx`).

---

## File Structure

```
supabase/migrations/
  20261121000100_client_facts.sql          source enum, client_facts, set/clear RPCs
  20261121000200_client_files.sql          bucket, storage policies, documents + data files, RPCs
  20261121000300_website_snapshots.sql     snapshots table + RPC
supabase/tests/040-knowledge.test.sql      facts + files + snapshots isolation and rules
src/lib/knowledge/
  fields.ts        field registry (keys, types, required, options)
  values.ts        validateFactValue (Zod per field type)
  sources.ts       source labels and which ones a user may pick directly
  gaps.ts          computeGaps (pure)
  queries.ts       getClientKnowledge, gapCountsFor
  actions.ts       setFactAction, clearFactAction
src/lib/files/
  limits.ts        caps, extensions, classifyUpload, objectPath
  parse-document.ts  extractDocumentText
  parse-data.ts    parseDataFile
  mask.ts          detectPersonalColumns, summariseTable
  actions.ts       processDocumentAction, processDataFileAction, deleteFileAction
src/lib/website/
  guard.ts         assertPublicAddress, checkedUrl, guardedLookup
  extract.ts       htmlToText, sameSiteLinks
  read-site.ts     readSite
  actions.ts       readWebsiteAction
src/components/knowledge/
  profile-form.tsx, source-select.tsx, gaps-card.tsx,
  documents-panel.tsx, data-files-panel.tsx, upload-button.tsx, website-panel.tsx
src/app/[locale]/app/[agencyId]/clients/[clientId]/page.tsx   (modify: sections)
src/components/clients/client-table.tsx                          (modify: gaps badge)
src/lib/clients/queries.ts                                       (modify: gapCount)
src/lib/errors.ts, messages/en.json, messages/ar.json, README.md (modify)
tests/unit/{fields,gaps,limits,parse-document,parse-data,mask,guard,extract,read-site}.test.ts
tests/unit/fixtures/make-files.ts          builds PDF/DOCX/PPTX/XLSX buffers in memory
e2e/knowledge-profile.spec.ts, e2e/knowledge-files.spec.ts, e2e/knowledge-website.spec.ts
e2e/fixtures/site-server.mjs               local site for website e2e
e2e/helpers.ts                             (modify: move createClient here)
playwright.config.ts                        (modify: second webServer + env)
```

---

### Task 1: Facts table and RPCs

**Files:**
- Create: `supabase/migrations/20261121000100_client_facts.sql`, `supabase/tests/040-knowledge.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerate)

**Interfaces:**
- Consumes: `public.can_access_client(uuid)`, `public.can_edit_client(uuid)`, `private.log_audit(uuid, text, text, text, jsonb)`.
- Produces:
  - `create type public.fact_source as enum (...)` with the nine labels in Global Constraints order.
  - `public.client_facts (id uuid pk default gen_random_uuid(), agency_id uuid not null references agencies on delete cascade, client_id uuid not null references clients on delete cascade, field text not null check (field ~ '^[a-z_]{1,64}$'), value jsonb, source fact_source not null, source_ref jsonb, contributed_by uuid not null references auth.users, updated_at timestamptz not null default now(), unique (client_id, field), check ((source = 'missing') = (value is null)), check (value is null or pg_column_size(value) <= 16384))`. RLS on; policy `client_facts_select` for select to authenticated using `can_access_client(client_id)`; grant select only.
  - `public.set_client_fact(_client uuid, _field text, _value jsonb, _source public.fact_source, _source_ref jsonb default null) returns void`: `GP:not_authenticated` / `GP:not_allowed` (not `can_edit_client`) / `GP:invalid_input` when: `_source = 'ai_suggestion'`; a user label (`verified`, `client_provided`, `assumption`, `outdated`, `missing`) with non-null `_source_ref`; or a `from_*` label whose ref is not `{"document_id"}` / `{"data_file_id"}` / `{"snapshot_id"}` of a row with the same `client_id` (for `from_website`, `status = 'ok'`). Until Tasks 4 and 8 create those tables, every `from_*` label raises `GP:invalid_input`; Tasks 4 and 8 replace the function with `create or replace` to add the lookups. Upsert on `(client_id, field)`; audit `fact.set` with `{field, source}`.
  - `public.clear_client_fact(_client uuid, _field text) returns void`: deletes the row; audit `fact.cleared`.

- [ ] **Step 1: Write the failing test** `040-knowledge.test.sql`, reusing the fixture shape of `020-isolation.test.sql` (agency A: ownerA, stratA1 assigned to clientA1, stratA2 unassigned, viewerA assigned to clientA1; agency B: ownerB, clientB1). Assertions:

```sql
as stratA1: lives_ok(set_client_fact(clientA1,'industry','"Retail"','client_provided'))
as stratA1: results_eq(select value from client_facts where client_id=clientA1 and field='industry', '"Retail"')
as stratA1: lives_ok(set_client_fact(clientA1,'industry','"Fashion"','verified'))    -- upsert, one row
            results_eq(count(*) where field='industry', 1)
as viewerA: throws_ok(set_client_fact(clientA1,...), 'GP:not_allowed');  isnt_empty(select from client_facts)
as stratA2: throws_ok(set_client_fact(clientA1,...), 'GP:not_allowed');  is_empty(select from client_facts)
as ownerB:  throws_ok(set_client_fact(clientA1,...), 'GP:not_allowed');  is_empty(select from client_facts)
as stratA1: throws_ok(set_client_fact(clientA1,'x','"v"','ai_suggestion'), 'GP:invalid_input')
as stratA1: throws_ok(set_client_fact(clientA1,'x','"v"','verified','{"document_id":"..."}'), 'GP:invalid_input')
as stratA1: throws_ok(set_client_fact(clientA1,'x','"v"','from_document','{"document_id":<random uuid>}'), 'GP:invalid_input')
as stratA1: throws_ok(set_client_fact(clientA1,'Bad-Key','"v"','verified'), ...)   -- check violation
as stratA1: throws_ok(set_client_fact(clientA1,'budget','"v"','missing'), ...)    -- missing needs null value
as stratA1: lives_ok(set_client_fact(clientA1,'budget',null,'missing'))
as stratA1: throws_ok(insert into client_facts ...)                                 -- 42501, RPC only
as stratA1: lives_ok(clear_client_fact(clientA1,'industry')); is_empty(where field='industry')
as ownerA:  isnt_empty(select from audit_events where action='fact.set')
authenticate_anon(): is_empty(select from client_facts)
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL in `040-knowledge` (function does not exist).
- [ ] **Step 3: Write the migration** with the objects above; `revoke execute ... from public, anon; grant execute ... to authenticated` on both RPCs.
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db`. Expected: all PASS.
- [ ] **Step 5: Regenerate types** `npm run db:types`, then `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit** `git add supabase src/lib/supabase/database.types.ts && git commit -m "feat(db): client facts with source labels"`

---

### Task 2: Field registry, value validation and gaps

**Files:**
- Create: `src/lib/knowledge/fields.ts`, `src/lib/knowledge/values.ts`, `src/lib/knowledge/sources.ts`, `src/lib/knowledge/gaps.ts`
- Test: `tests/unit/fields.test.ts`, `tests/unit/gaps.test.ts`

**Interfaces:**
- Produces:
  - `type FieldType = "text" | "longtext" | "select" | "list" | "products" | "money" | "country"`
  - `type FieldDef = { key: string; type: FieldType; required: boolean; options?: readonly string[] }`
  - `FIELDS: readonly FieldDef[]` in this order: `company` longtext **required**; `country` country; `industry` text **required**; `sub_industry` text; `business_model` select **required** options `b2b, b2c, d2c, marketplace, hybrid`; `products` products **required**; `ideal_customers` longtext **required**; `objectives` longtext **required**; `budget` money; `channels` list; `competitors` list; `sales_cycle` text; `sales_process` longtext. Labels live in messages under `knowledge.fields.<key>`, not in the registry.
  - `fieldByKey(key: string): FieldDef | undefined`
  - `validateFactValue(field: FieldDef, value: unknown): { ok: true; value: unknown } | { ok: false }`. Shapes: text ≤ 200 chars trimmed non-empty; longtext ≤ 4000; select one of options; list ≤ 50 strings each ≤ 200; products ≤ 50 of `{ name: string ≤ 200, price?: { amount: number ≥ 0, currency: string /^[A-Z]{3}$/ } }`; money `{ amount ≥ 0, currency /^[A-Z]{3}$/, period: "month" | "quarter" | "year" | "total" }`; country ISO-3166 alpha-2 from the list used by `src/components/agency/country-select.tsx`.
  - `FACT_SOURCES` (all nine), `USER_SOURCES = ["verified","client_provided","assumption","outdated","missing"] as const`, `REF_SOURCES = ["from_document","from_data_file","from_website"] as const`, `type FactSource`.
  - `type FactRow = { field: string; value: unknown; source: FactSource }`
  - `computeGaps(facts: FactRow[]): { key: string; reason: "absent" | "missing" | "outdated" }[]`: one entry per **required** field, in `FIELDS` order, that has no row, or a row with source `missing` or `outdated`.

- [ ] **Step 1: Write the failing tests.**

```ts
// fields.test.ts
expect(FIELDS.filter(f => f.required).map(f => f.key))
  .toEqual(["company","industry","business_model","products","ideal_customers","objectives"]);
expect(validateFactValue(fieldByKey("business_model")!, "d2c").ok).toBe(true);
expect(validateFactValue(fieldByKey("business_model")!, "saas").ok).toBe(false);
expect(validateFactValue(fieldByKey("industry")!, "   ").ok).toBe(false);
expect(validateFactValue(fieldByKey("products")!, [{ name: "Plan", price: { amount: 499, currency: "EGP" } }]).ok).toBe(true);
expect(validateFactValue(fieldByKey("products")!, [{ name: "Plan", price: { amount: -1, currency: "EGP" } }]).ok).toBe(false);
expect(validateFactValue(fieldByKey("budget")!, { amount: 20000, currency: "egp", period: "month" }).ok).toBe(false);
expect(validateFactValue(fieldByKey("competitors")!, Array(51).fill("x")).ok).toBe(false);
// every field has en and ar labels
for (const f of FIELDS) { expect(en.knowledge.fields[f.key].label).toBeTruthy(); expect(ar.knowledge.fields[f.key].label).toBeTruthy(); }

// gaps.test.ts
expect(computeGaps([])).toHaveLength(6);
expect(computeGaps([{ field: "industry", value: "Retail", source: "verified" }]).map(g => g.key)).not.toContain("industry");
expect(computeGaps([{ field: "industry", value: null, source: "missing" }])).toContainEqual({ key: "industry", reason: "missing" });
expect(computeGaps([{ field: "industry", value: "x", source: "outdated" }])).toContainEqual({ key: "industry", reason: "outdated" });
expect(computeGaps([{ field: "budget", value: null, source: "missing" }])).toHaveLength(6); // optional field never a gap
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/fields.test.ts tests/unit/gaps.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the four modules, and add `knowledge.fields.<key>.{label,hint}` and `knowledge.options.business_model.<opt>` to `messages/en.json` and `messages/ar.json`. Export the country list from `country-select.tsx` if it is not already importable.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS (including messages parity).
- [ ] **Step 5: Commit** `git commit -m "feat: client field registry, validation and gaps"`

---

### Task 3: Profile and gaps interface

**Files:**
- Create: `src/lib/knowledge/queries.ts`, `src/lib/knowledge/actions.ts`, `src/components/knowledge/profile-form.tsx`, `src/components/knowledge/source-select.tsx`, `src/components/knowledge/gaps-card.tsx`, `e2e/knowledge-profile.spec.ts`
- Modify: `src/app/[locale]/app/[agencyId]/clients/[clientId]/page.tsx` (replace the `profileComingSoon` line with Profile and Gaps sections), `src/lib/clients/queries.ts` (`ClientSummary.gapCount: number`), `src/components/clients/client-table.tsx` (gaps badge), `e2e/helpers.ts` (move `createClient(page, agencyId, name): Promise<string>` here from `clients.spec.ts` and import it there), messages.

**Interfaces:**
- Consumes: Task 1 RPCs; Task 2 `FIELDS`, `validateFactValue`, `computeGaps`, `USER_SOURCES`.
- Produces:
  - `getClientKnowledge(clientId: string): Promise<{ facts: (FactRow & { sourceRef: Record<string,string> | null; updatedAt: string; contributorName: string })[]; documents: DocumentItem[]; dataFiles: DataFileItem[]; website: WebsiteItem | null }>`. In this task `documents`, `dataFiles` return `[]` and `website` `null`; Tasks 7 and 9 fill them (types `DocumentItem`, `DataFileItem`, `WebsiteItem` are declared there).
  - `gapCountsFor(clientIds: string[]): Promise<Map<string, number>>` (one query on `client_facts` `in` the ids, then `computeGaps`).
  - `setFactAction(locale: Locale, clientId: string, field: string, value: unknown, source: FactSource, sourceRef: Record<string,string> | null): Promise<ActionResult>`: rejects unknown fields and invalid values with `invalid_input` before calling the RPC; `missing` sends `value: null`. Revalidates the agency layout.
  - `clearFactAction(locale: Locale, clientId: string, field: string): Promise<ActionResult>`
  - Test ids: `profile-field-<key>`, `profile-source-<key>`, `profile-save-<key>`, `profile-saved-<key>`, `gaps-card`, `gap-<key>`, `gaps-count`, `client-gaps-badge-<clientId>`.
- Behaviour: one form row per field (input by type), a source select per field (offers `USER_SOURCES` now; Task 7 and 9 add the `from_*` choices with a reference picker), saved per field. Each saved fact shows its source label and contributor. Viewers see values and labels as text, with no inputs. The Gaps card lists required gaps with reason, or a "no gaps" message.

- [ ] **Step 1: Write the failing e2e** `knowledge-profile.spec.ts`:
  - Owner creates agency and client "Nile Foods". Gaps card shows `gaps-count` = 6.
  - Fill `industry` "Food delivery", source `client_provided`, save → `profile-saved-industry` visible; gaps count 5; `gap-industry` gone.
  - Set `objectives` source `missing` (value input disabled) → `gap-objectives` still listed with the "missing" reason.
  - Clients list shows `client-gaps-badge-<id>` containing "5".
  - Repeat the industry step on `/ar/...`: the page is `dir="rtl"` and the source label text is Arabic.
  - A viewer assigned to the client sees "Food delivery" and no `profile-save-industry` button.
- [ ] **Step 2: Run** `npx playwright test e2e/knowledge-profile.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** queries, actions, components, page sections, list badge and messages (`knowledge.profile.*`, `knowledge.sources.<label>`, `knowledge.gaps.*`). Remove the now-unused `clients.profileComingSoon` key from both message files.
- [ ] **Step 4: Run** `npm run check && npm run e2e`. Expected: all PASS, including the existing `clients.spec.ts` after the helper move.
- [ ] **Step 5: Commit** `git commit -m "feat: client profile with source labels and gaps view"`

---

### Task 4: File storage, file tables and RPCs

**Files:**
- Create: `supabase/migrations/20261121000200_client_files.sql`
- Modify: `supabase/tests/040-knowledge.test.sql`, `src/lib/errors.ts`, `messages/*.json` (`errors.file_too_large`, `errors.unsupported_type`, `errors.parse_failed`), `README.md` (rule 10 code list), `src/lib/supabase/database.types.ts`

**Interfaces:**
- Produces:
  - Bucket: `insert into storage.buckets (id, name, public, file_size_limit) values ('client-files','client-files', false, 26214400) on conflict do nothing`.
  - `public.client_file_allowed(_name text, _write boolean) returns boolean` (stable security definer): true only when `_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|docx|pptx|txt|csv|xlsx)$'`, segment 2 is a client whose `agency_id` equals segment 1, and `can_edit_client` (write) or `can_access_client` (read). Malformed input returns false, never raises.
  - Storage policies on `storage.objects` for `authenticated`: select `bucket_id = 'client-files' and client_file_allowed(name, false)`; insert and delete `... client_file_allowed(name, true)`. No update policy.
  - `public.client_documents (id, agency_id, client_id, file_name text check 1..255, mime text, size_bytes bigint, storage_path text unique, parse_status text check in ('pending','parsed','failed') default 'pending', parse_error text, text_content text, page_count int, uploaded_by uuid, created_at)`.
  - `public.client_data_files (same file columns, kind text check in ('ad_platform','analytics','crm','other'), period_start date, period_end date check (period_end >= period_start), summary jsonb, masked_columns text[], parsed_preview jsonb)`.
  - Both: RLS select via `can_access_client(client_id)`, select-only grant.
  - `public.register_client_document(_client uuid, _path text, _file_name text) returns uuid` and `public.register_client_data_file(_client uuid, _path text, _file_name text, _kind text, _period_start date default null, _period_end date default null) returns uuid`: require `can_edit_client`; require `_path` to start with `<agency>/<client>/` of that client and match the name pattern; read `size` and `mimetype` from `storage.objects.metadata` for that path (`GP:not_found` if absent); extension must belong to the kind (documents: pdf, docx, pptx, txt; data: csv, xlsx) else `GP:unsupported_type`; size > 10485760 (documents) or > 26214400 (data) → `GP:file_too_large`. Audit `document.uploaded` / `data_file.uploaded`.
  - `public.finish_client_document(_id uuid, _text text, _pages int) returns void`, `public.fail_client_document(_id uuid, _error text) returns void`, `public.finish_client_data_file(_id uuid, _summary jsonb, _masked text[], _preview jsonb) returns void`, `public.fail_client_data_file(_id uuid, _error text) returns void`: `can_edit_client` on the row's client, row must be `pending` (`GP:invalid_input` otherwise); `_text` truncated to 1,000,000 chars; `_error` one of `no_text`, `corrupt`, `too_many_rows`, `unsupported` else `GP:invalid_input`.
  - `public.delete_client_document(_id uuid) returns text` and `public.delete_client_data_file(_id uuid) returns text`: `can_edit_client`; delete the row; set every `client_facts` row of that client whose `source_ref` points at it to `source = 'outdated', source_ref = null`; audit; return the storage path (the app removes the object).
  - `create or replace function public.set_client_fact(...)`: now accepts `from_document` / `from_data_file` refs to rows of the same client (any parse status).
  - `src/lib/errors.ts`: add the three codes to `ErrorCode` and `GP_CODES`.

- [ ] **Step 1: Extend the failing test** (insert objects into `storage.objects` as `postgres` with `metadata = '{"size":1000,"mimetype":"application/pdf"}'`):

```sql
as stratA1: ok(client_file_allowed(A||'/'||clientA1||'/'||uuid||'.pdf', true))
as stratA1: ok(not client_file_allowed(B||'/'||clientA1||'/'||uuid||'.pdf', true))   -- agency/client mismatch
as stratA1: ok(not client_file_allowed('../'||clientA1||'/x.pdf', false))             -- malformed, no error
as viewerA: ok(not client_file_allowed(<A1 path>, true)); ok(client_file_allowed(<A1 path>, false))
as stratA2: ok(not client_file_allowed(<A1 path>, false))
as ownerB:  is_empty(select from storage.objects where bucket_id='client-files')
as stratA1: lives_ok(register_client_document(clientA1, <A1 pdf path>, 'تقرير.pdf'))
as stratA1: throws_ok(register_client_document(clientA1, <path of a .csv object>, 'x.csv'), 'GP:unsupported_type')
as stratA1: throws_ok(register_client_document(clientA1, <pdf object with size 10485761>, 'big.pdf'), 'GP:file_too_large')
as stratA1: throws_ok(register_client_document(clientA1, <path with no object>, 'x.pdf'), 'GP:not_found')
as viewerA: throws_ok(register_client_document(...), 'GP:not_allowed')
as stratA1: lives_ok(finish_client_document(doc, 'hello', 1)); throws_ok(finish_client_document(doc, 'again', 1), 'GP:invalid_input')
as stratA1: throws_ok(fail_client_document(doc2, 'whatever'), 'GP:invalid_input')
as stratA1: lives_ok(set_client_fact(clientA1,'industry','"Retail"','from_document', jsonb_build_object('document_id', doc)))
as ownerB:  is_empty(select from client_documents)
as stratA1: results_eq(delete_client_document(doc), <A1 pdf path>)
            results_eq(select source::text, source_ref from client_facts where field='industry', ('outdated', null))
-- data files: same pattern for register (xlsx ok, pdf → unsupported_type, 26214401 → file_too_large), finish, delete
```

- [ ] **Step 2: Run** `npx supabase test db`. Expected: FAIL.
- [ ] **Step 3: Write the migration; update `errors.ts`, messages and README rule 10.**
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db && npm run db:types && npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(db): private client files with documents and data files"`

---

### Task 5: Upload rules and document parsing

**Files:**
- Create: `src/lib/files/limits.ts`, `src/lib/files/parse-document.ts`, `tests/unit/fixtures/make-files.ts`
- Test: `tests/unit/limits.test.ts`, `tests/unit/parse-document.test.ts`
- Modify: `package.json` (deps `unpdf`, `mammoth`, `jszip`; dev `pdf-lib`)

**Interfaces:**
- Produces:
  - `DOCUMENT_MAX_BYTES = 10 * 1024 * 1024`, `DATA_FILE_MAX_BYTES = 25 * 1024 * 1024`
  - `type UploadKind = "document" | "data"`; `type FileExt = "pdf" | "docx" | "pptx" | "txt" | "csv" | "xlsx"`
  - `classifyUpload(fileName: string, size: number, kind: UploadKind): { ok: true; ext: FileExt; contentType: string } | { ok: false; error: "unsupported_type" | "file_too_large" }`: extension from the name, lower-cased; the browser MIME is ignored. `contentType` is the canonical MIME for the extension (`text/csv` for csv, `text/plain` for txt, the OOXML types for docx/pptx/xlsx, `application/pdf`).
  - `objectPath(agencyId: string, clientId: string, ext: FileExt): string` → `${agencyId}/${clientId}/${crypto.randomUUID()}.${ext}`
  - `extractDocumentText(bytes: Uint8Array, ext: "pdf" | "docx" | "pptx" | "txt"): Promise<{ ok: true; text: string; pages: number | null } | { ok: false; error: "no_text" | "corrupt" }>`: PDF via `unpdf` (`pages` = page count); DOCX via `mammoth.extractRawText`; PPTX via `jszip`, reading `ppt/slides/slide{n}.xml` in numeric order and joining `<a:t>` text (`pages` = slide count); TXT decoded as UTF-8 (strip BOM). Whitespace-only result → `no_text`; any thrown error → `corrupt`.
  - `make-files.ts`: `makePdf(lines: string[]): Promise<Uint8Array>` (pdf-lib, one page per line; empty array → one blank page), `makeDocx(paragraphs: string[])`, `makePptx(slides: string[])`, `makeXlsx(rows: (string|number)[][])` (exceljs, used in Task 6).

- [ ] **Step 1: Write the failing tests.**

```ts
expect(classifyUpload("Report.PDF", 1000, "document")).toEqual({ ok: true, ext: "pdf", contentType: "application/pdf" });
expect(classifyUpload("تقرير الحملة.csv", 1000, "data")).toMatchObject({ ok: true, ext: "csv", contentType: "text/csv" });
expect(classifyUpload("deck.key", 1000, "document")).toEqual({ ok: false, error: "unsupported_type" });
expect(classifyUpload("data.csv", 1000, "document")).toEqual({ ok: false, error: "unsupported_type" });
expect(classifyUpload("a.pdf", DOCUMENT_MAX_BYTES + 1, "document")).toEqual({ ok: false, error: "file_too_large" });
expect(classifyUpload("a.xlsx", DATA_FILE_MAX_BYTES, "data").ok).toBe(true);
expect(objectPath(A, C, "csv")).toMatch(new RegExp(`^${A}/${C}/[0-9a-f-]{36}\\.csv$`));

expect(await extractDocumentText(await makePdf(["Hello", "World"]), "pdf")).toMatchObject({ ok: true, pages: 2 });
expect((await extractDocumentText(await makeDocx(["Brand guide", "مرحبا"]), "docx") as any).text).toContain("مرحبا");
expect(await extractDocumentText(await makePptx(["Slide one", "Slide two"]), "pptx")).toMatchObject({ ok: true, pages: 2 });
expect(await extractDocumentText(new TextEncoder().encode("﻿notes"), "txt")).toMatchObject({ ok: true, text: "notes" });
expect(await extractDocumentText(await makePdf([]), "pdf")).toEqual({ ok: false, error: "no_text" });
expect(await extractDocumentText(new Uint8Array([1, 2, 3]), "docx")).toEqual({ ok: false, error: "corrupt" });
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/limits.test.ts tests/unit/parse-document.test.ts`. Expected: FAIL.
- [ ] **Step 3: Install deps and implement.**
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: upload rules and document text extraction"`

---

### Task 6: Data-file parsing and personal-data masking

**Files:**
- Create: `src/lib/files/parse-data.ts`, `src/lib/files/mask.ts`
- Test: `tests/unit/parse-data.test.ts`, `tests/unit/mask.test.ts`
- Modify: `package.json` (deps `papaparse`, `exceljs`)

**Interfaces:**
- Produces:
  - `type Table = { headers: string[]; rows: string[][] }`
  - `parseDataFile(bytes: Uint8Array, ext: "csv" | "xlsx"): Promise<{ ok: true; table: Table } | { ok: false; error: "no_text" | "corrupt" | "too_many_rows" }>`: CSV via papaparse (UTF-8, BOM stripped, delimiter auto-detected, empty lines skipped); XLSX via exceljs, first worksheet, cell values as display strings (dates as ISO `YYYY-MM-DD`). First row is the header; blank headers become `column_<n>`. More than `MAX_ROWS = 100_000` data rows → `too_many_rows`. No header row → `no_text`.
  - `detectPersonalColumns(table: Table): number[]` (indexes). A column is personal when either:
    - its normalised header (lower-case, trimmed, inner whitespace/`_`/`-` collapsed to one space) is in `{name, full name, first name, last name, customer name, contact name, lead name, client name, email, e-mail, email address, phone, phone number, mobile, mobile number, telephone, tel, whatsapp, address, street, street address, الاسم, اسم, الاسم الكامل, اسم العميل, البريد الإلكتروني, البريد, الايميل, ايميل, الهاتف, هاتف, رقم الهاتف, الجوال, جوال, موبايل, رقم الموبايل, واتساب, العنوان, عنوان}`, or
    - at least half of its first 200 non-empty values match an email (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`) or a phone: `/^\+?[\d\s\-().]{8,20}$/` with at least 8 digits **and** (starting with `+` or `0`, or containing a space, `-` or `(`).
  - `summariseTable(table: Table, personal: number[]): { summary: DataSummary; preview: string[][] }` where `type DataSummary = { rowCount: number; columns: { name: string; type: "number" | "date" | "text"; masked: boolean; distinct?: number; total?: number; min?: string; max?: string }[] }`. Type is `number` when every non-empty value parses as a number after removing thousands separators, `date` when every non-empty value is an ISO date or `D/M/YYYY`, else `text`. Numbers get `total`; dates get `min`/`max` (ISO); text and masked columns get `distinct`. Masked columns are always typed `text` and get only `distinct`. `preview` = header row + first 20 rows, masked cells replaced by `"•••"`. **No raw value from a masked column appears anywhere in the output.**

- [ ] **Step 1: Write the failing tests.**

```ts
const t = { headers: ["Campaign name","Ad set name","Impressions","Email","Phone","الاسم","Contact","Spend","Date"],
  rows: [["Summer","Lookalike","12345678","a@x.com","+20 100 123 4567","سارة","01012345678","1,200.50","2026-10-01"],
         ["Winter","Retarget","23456789","b@y.com","(02) 2345-6789","محمد","01198765432","800","2026-10-31"]] };
expect(detectPersonalColumns(t)).toEqual([3, 4, 5, 6]);
const { summary, preview } = summariseTable(t, [3, 4, 5, 6]);
expect(summary.rowCount).toBe(2);
expect(summary.columns[2]).toMatchObject({ name: "Impressions", type: "number", total: 35802467, masked: false });
expect(summary.columns[7]).toMatchObject({ type: "number", total: 2000.5 });
expect(summary.columns[8]).toMatchObject({ type: "date", min: "2026-10-01", max: "2026-10-31" });
expect(summary.columns[3]).toEqual({ name: "Email", type: "text", masked: true, distinct: 2 });
const out = JSON.stringify({ summary, preview });
for (const raw of ["a@x.com","+20 100 123 4567","سارة","01012345678","(02) 2345-6789"]) expect(out).not.toContain(raw);
expect(preview[1][3]).toBe("•••");

expect(await parseDataFile(new TextEncoder().encode("﻿a;b\n1;2\n\n3;4"), "csv"))
  .toEqual({ ok: true, table: { headers: ["a","b"], rows: [["1","2"],["3","4"]] } });
expect(await parseDataFile(await makeXlsx([["Day","Clicks"],["2026-10-01", 5]]), "xlsx"))
  .toMatchObject({ ok: true, table: { headers: ["Day","Clicks"], rows: [["2026-10-01","5"]] } });
expect(await parseDataFile(new Uint8Array([0xff, 0x00, 0x13]), "xlsx")).toEqual({ ok: false, error: "corrupt" });
expect(await parseDataFile(new TextEncoder().encode(""), "csv")).toEqual({ ok: false, error: "no_text" });
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/parse-data.test.ts tests/unit/mask.test.ts`. Expected: FAIL.
- [ ] **Step 3: Install deps and implement.**
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: data-file parsing with personal-data masking"`

---

### Task 7: Documents and data files interface

**Files:**
- Create: `src/lib/files/actions.ts`, `src/components/knowledge/upload-button.tsx`, `src/components/knowledge/documents-panel.tsx`, `src/components/knowledge/data-files-panel.tsx`, `e2e/knowledge-files.spec.ts`
- Modify: `src/lib/knowledge/queries.ts` (fill `documents`, `dataFiles`), `src/components/knowledge/source-select.tsx` (add `from_document` and `from_data_file` with a picker of this client's items), client page (Documents and Data files sections), messages (`knowledge.documents.*`, `knowledge.dataFiles.*`, `knowledge.kinds.*`, `knowledge.parseErrors.*`)

**Interfaces:**
- Consumes: Task 4 RPCs; Task 5 `classifyUpload`, `objectPath`, `extractDocumentText`; Task 6 `parseDataFile`, `detectPersonalColumns`, `summariseTable`; `createSupabaseBrowserClient`.
- Produces:
  - `type DocumentItem = { id: string; fileName: string; sizeBytes: number; status: "pending" | "parsed" | "failed"; error: string | null; pageCount: number | null; createdAt: string }`
  - `type DataFileItem = { id: string; fileName: string; kind: string; periodStart: string | null; periodEnd: string | null; status: "pending" | "parsed" | "failed"; error: string | null; summary: DataSummary | null; maskedColumns: string[]; preview: string[][] | null; createdAt: string }`
  - `processDocumentAction(locale: Locale, clientId: string, path: string, fileName: string): Promise<ActionResult<{ id: string }>>`: register → download with the user's session → `extractDocumentText` → finish or fail. If `register` fails, remove the uploaded object and return the error. A parse failure is **not** an action error: the row ends `failed` and the action returns ok.
  - `processDataFileAction(locale: Locale, clientId: string, path: string, fileName: string, kind: string, periodStart: string | null, periodEnd: string | null): Promise<ActionResult<{ id: string }>>`: same flow with `parseDataFile` → `detectPersonalColumns` → `summariseTable`; `masked_columns` = header names of the masked columns.
  - `deleteFileAction(locale: Locale, kind: "document" | "data", id: string): Promise<ActionResult>`: delete RPC, then remove the returned path from Storage.
  - Upload flow in `upload-button.tsx`: `classifyUpload` (show the translated error and stop) → `storage.from("client-files").upload(objectPath(...), file, { contentType, upsert: false })` → the process action → refresh.
  - Test ids: `doc-upload`, `doc-row-<fileName>`, `doc-status-<fileName>`, `doc-delete-<fileName>`, `data-upload`, `data-kind`, `data-row-<fileName>`, `data-summary-<fileName>`, `data-masked-<fileName>`, `upload-error`.
- Viewers see lists and summaries, no upload or delete controls.

- [ ] **Step 1: Write the failing e2e** `knowledge-files.spec.ts` (files built in the test with `setInputFiles({ name, mimeType, buffer })`):
  - Strategist uploads `notes.txt` ("Brand voice: warm") → `doc-status-notes.txt` shows "Ready".
  - Uploads `broken.docx` (bytes `1,2,3`) → status shows the translated "could not read" text; the row has a delete button; delete removes the row.
  - Uploads `deck.key` → `upload-error` shows the unsupported-type message; nothing listed.
  - Uploads data file `تقرير الحملة.csv` with MIME `application/vnd.ms-excel`, kind `crm`, content `Campaign name,Email,Spend\nSummer,a@x.com,100\nWinter,b@y.com,50` → `data-summary-…` shows "2 rows" and Spend total 150; `data-masked-…` lists `Email`; the page text does not contain `a@x.com`.
  - Sets fact `industry` with source `from_document` → picker lists `notes.txt` → saved label reads "From document · notes.txt". Deleting `notes.txt` turns that label to "Outdated".
  - Viewer sees `notes.txt` and no `doc-upload`.
- [ ] **Step 2: Run** `npx playwright test e2e/knowledge-files.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check && npx supabase test db && npm run e2e`. Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: client documents and data files with parsing"`

---

### Task 8: Website guard, reader and snapshots table

**Files:**
- Create: `supabase/migrations/20261121000300_website_snapshots.sql`, `src/lib/website/guard.ts`, `src/lib/website/extract.ts`, `src/lib/website/read-site.ts`
- Test: `tests/unit/guard.test.ts`, `tests/unit/extract.test.ts`, `tests/unit/read-site.test.ts`; extend `supabase/tests/040-knowledge.test.sql`
- Modify: `package.json` (deps `node-html-parser`, `ipaddr.js`, `undici`), `src/lib/supabase/database.types.ts`

**Interfaces:**
- Produces (database):
  - `public.website_snapshots (id, agency_id, client_id, url text, status text check in ('ok','failed'), error text, pages jsonb not null default '[]', text_content text, fetched_at timestamptz default now(), created_by uuid)`; RLS select via `can_access_client`; select-only grant.
  - `public.record_website_snapshot(_client uuid, _url text, _status text, _error text, _pages jsonb, _text text) returns uuid`: `can_edit_client`; `_url ~* '^https?://'`; `_error` in (`blocked`, `unreachable`, `not_html`, `too_large`, `timeout`, `no_text`) when failed, null when ok; text truncated to 500,000 chars; audit `website.read`.
  - `create or replace public.set_client_fact`: `from_website` accepts `{"snapshot_id"}` of an `ok` snapshot of the same client.
- Produces (app):
  - `assertPublicAddress(ip: string): void`: throws `GuardError("blocked")` unless `ipaddr.process(ip).range() === "unicast"` (IPv4-mapped IPv6 is unwrapped by `process`).
  - `checkedUrl(raw: string, base?: URL): URL`: throws `GuardError("blocked")` unless the scheme is `http:`/`https:`, there are no credentials, and the port is empty, 80 or 443. Honors `allowHosts` (below).
  - `guardedLookup`: an `undici` `connect.lookup`-compatible function that resolves with `dns.lookup(host, { all: true })` and rejects with `GuardError("blocked")` if **any** address fails `assertPublicAddress`. Used by `fetchAgent = new Agent({ connect: { lookup: guardedLookup } })`, so the check happens on the address actually connected to.
  - Test allowance: `allowHosts(): Set<string>` from server-only env `WEBSITE_FETCH_ALLOW_HOSTS` (comma-separated `host:port`), **ignored when `process.env.VERCEL` is set**. Allowed hosts skip `assertPublicAddress` and the port rule. Used only by e2e.
  - `htmlToText(html: string): { title: string; text: string }`: drop `script, style, noscript, svg, iframe, template`; collapse whitespace.
  - `sameSiteLinks(html: string, base: URL): URL[]`: absolute `http(s)` links whose hostname equals the base hostname ignoring a leading `www.`; fragments stripped; deduplicated; extensions `pdf, jpg, jpeg, png, gif, svg, webp, zip, mp4, mp3, doc, docx, xls, xlsx, ppt, pptx` skipped; document order.
  - `readSite(start: string, deps?: { fetch?: typeof fetch; now?: () => Date }): Promise<{ ok: true; pages: { url: string; fetchedAt: string }[]; text: string } | { ok: false; error: "blocked" | "unreachable" | "not_html" | "too_large" | "timeout" | "no_text" }>`. Rules: `MAX_PAGES = 5` (start page included), `TIMEOUT_MS = 8000` per request, `MAX_BYTES = 2 * 1024 * 1024` per response (stream and abort past it), `redirect: "manual"` with at most 5 hops per page, each `Location` passed through `checkedUrl`; only `text/html` bodies. The start page failing → `ok: false` with its reason; later pages failing are skipped. Combined text is `# <title> (<url>)\n<text>` per page. All text empty → `no_text`.

- [ ] **Step 1: Write the failing tests.**

```ts
// guard.test.ts
for (const ip of ["127.0.0.1","10.0.0.5","172.16.0.1","192.168.1.1","169.254.169.254","100.64.0.1","0.0.0.0","::1","fe80::1","fc00::1","::ffff:127.0.0.1"])
  expect(() => assertPublicAddress(ip)).toThrow(GuardError);
expect(() => assertPublicAddress("93.184.216.34")).not.toThrow();
expect(() => checkedUrl("file:///etc/passwd")).toThrow(GuardError);
expect(() => checkedUrl("http://user:pw@example.com")).toThrow(GuardError);
expect(() => checkedUrl("http://example.com:8080/")).toThrow(GuardError);
expect(checkedUrl("/about", new URL("https://example.com/")).href).toBe("https://example.com/about");
// guardedLookup with a stubbed dns returning ["93.184.216.34","127.0.0.1"] rejects with GuardError

// extract.test.ts
expect(htmlToText("<title>Nile</title><style>x{}</style><p>Fresh  food</p><script>evil()</script>"))
  .toEqual({ title: "Nile", text: "Nile Fresh food" });
expect(sameSiteLinks('<a href="/about#team">a</a><a href="https://www.nile.com/pricing">p</a><a href="https://other.com">o</a><a href="/menu.pdf">m</a><a href="/about">dup</a>',
  new URL("https://nile.com/")).map(String)).toEqual(["https://nile.com/about","https://www.nile.com/pricing"]);

// read-site.test.ts (fetch stubbed)
// - home links to 7 same-site pages → pages.length === 5
// - home 302 → Location "http://169.254.169.254/" → { ok: false, error: "blocked" }
// - second page 302 → private address → skipped, other pages kept
// - home content-type application/pdf → { ok: false, error: "not_html" }
// - home body larger than MAX_BYTES → { ok: false, error: "too_large" }
// - fetch rejects with AbortError → { ok: false, error: "timeout" }
// - fetch rejects with GuardError → { ok: false, error: "blocked" }
```

  pgTAP additions: stratA1 records an `ok` snapshot; ownerB sees no snapshots; viewerA cannot record (`GP:not_allowed`); `from_website` fact with that snapshot id succeeds; with a `failed` snapshot id → `GP:invalid_input`; `_error = 'nope'` → `GP:invalid_input`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/guard.test.ts tests/unit/extract.test.ts tests/unit/read-site.test.ts && npx supabase test db`. Expected: FAIL.
- [ ] **Step 3: Install deps; write the migration and the three modules.**
- [ ] **Step 4: Run** `npx supabase db reset && npx supabase test db && npm run db:types && npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: guarded website reader and snapshots"`

---

### Task 9: Website interface, documentation and milestone check

**Files:**
- Create: `src/lib/website/actions.ts`, `src/components/knowledge/website-panel.tsx`, `e2e/knowledge-website.spec.ts`, `e2e/fixtures/site-server.mjs`
- Modify: `src/lib/knowledge/queries.ts` (fill `website`), `source-select.tsx` (add `from_website`), client page (Website section), `playwright.config.ts`, messages (`knowledge.website.*`), `README.md`

**Interfaces:**
- Consumes: Task 8 `readSite`, `record_website_snapshot`.
- Produces:
  - `type WebsiteItem = { id: string; url: string; status: "ok" | "failed"; error: string | null; pages: { url: string; fetchedAt: string }[]; fetchedAt: string }` (latest snapshot of the client).
  - `readWebsiteAction(locale: Locale, clientId: string, url: string): Promise<ActionResult<{ snapshotId: string }>>`: validates the URL with `checkedUrl`, runs `readSite`, records the snapshot (ok or failed). A failed read is recorded and returned as ok; the panel shows the translated reason and claims nothing.
  - Website panel: URL input prefilled from `clients.website`, "Read now", list of pages read with times, or the failure reason. Test ids: `website-url`, `website-read`, `website-pages`, `website-error`.
  - `e2e/fixtures/site-server.mjs`: Node `http` server on `127.0.0.1:3999` serving `/` (title "Nile Foods", links to `/about` and `/pricing`), `/about`, `/pricing`, and `/down` returning 500.
  - `playwright.config.ts`: `webServer` becomes an array: the fixture server first, then the app with `env: { WEBSITE_FETCH_ALLOW_HOSTS: "127.0.0.1:3999" }`.
  - README: under "Architecture rules" add:
    12. Every client fact carries a source label; `from_document`, `from_data_file` and `from_website` need a reference to an item of the same client, and deleting that item marks the fact `outdated`. Why: a report must never cite a source that does not exist.
    13. Personal-data columns in data files are masked before anything derived from the file is stored; only the private original keeps raw values. Why: CRM exports hold personal data the deliverables do not need.
    14. Server-side fetches of user-entered URLs go through `src/lib/website/guard.ts`; `WEBSITE_FETCH_ALLOW_HOSTS` is for e2e only and ignored on Vercel. Why: a URL field must not reach internal services.
  - README hosted setup: note that the `client-files` bucket is created by the migration (no dashboard step).

- [ ] **Step 1: Write the failing e2e** `knowledge-website.spec.ts`:
  - Strategist reads `http://127.0.0.1:3999/` → `website-pages` lists 3 URLs.
  - Sets `company` with source `from_website` → saved label reads "From website".
  - Reads `http://127.0.0.1:3999/down` → `website-error` shows the translated "could not reach" text.
  - Reads `http://localhost:3000/` (not in the allow list) → `website-error` shows the "blocked" text.
  - Same page in `/ar` is `dir="rtl"` with Arabic labels.
- [ ] **Step 2: Run** `npx playwright test e2e/knowledge-website.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Full milestone check:** `npm run check && npx supabase test db && npm run e2e`. Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: website reading; docs: knowledge base rules"`

---

## Out of scope (later milestones)

AI digests and full-text search over parsed text (M3); OCR; background parsing for larger files (M3, Trigger.dev); deleting Storage objects when a whole client or agency is deleted (no delete-client UI exists yet; add with that UI); owner review of Arabic copy (before launch).
