# Milestone 2: Client Knowledge Base, Design

Status: draft for owner approval. Parent spec: `2026-11-16-growpin-saas-design.md` (section 7.3, milestone 2). Architecture rules in the README apply to every change here.

## 1. Intent

Today a client is a name and a website. The agents in milestone 3 and the reports in milestone 4 need real, trustworthy client knowledge. M2 gives each client a **structured profile**, **uploaded documents**, **uploaded data files** and **website text**, and it labels the source of every fact so a report can later say where a claim came from. Missing information stays visible as a gap and is never silently filled.

Success: a strategist opens a client, fills the profile, uploads a sales deck and an ad-platform CSV, reads the client's website, and sees a gaps view that says exactly what is still missing. A viewer sees all of it and can change none of it. Another agency sees nothing.

## 2. Goals, non-goals, anti-goals

**Goals**
- Profile fields from spec 7.3, each fact carrying a source label, a reference and a contributor.
- Documents (PDF, DOCX, PPTX, TXT) stored privately and parsed to text.
- Data files (CSV, XLSX) stored privately, parsed, summarised, with personal-data columns masked.
- Website reading with a record of which URLs were read and when, and an honest failure state.
- A gaps view per client.
- Everything works in English and Arabic, dark and light.

**Non-goals (later milestones)**
- AI digests of documents and files (M3, with OpenRouter). M2 has no AI calls and no AI keys.
- Agents, runs, plans, reports, sharing, billing.
- Vector search. Postgres full-text search over parsed text is also left to M3.
- Background job workers (Trigger.dev arrives in M3). M2 parses inside the request, so file sizes are capped.

**Anti-goals (a failure even if it technically works)**
- A fact shown without a truthful source label.
- Raw personal data (names, emails, phone numbers from a CRM export) appearing in any stored summary, parsed table or log.
- A client's files readable by another agency, or by a member who is not allowed to see that client.
- The server fetching internal addresses on behalf of a user-entered URL.

## 3. Constraints

- README architecture rules 1 to 11 hold. In particular: RLS on every table; tables changed by RPCs have no direct write policies; no service-role key in app code; every string through next-intl with identical key sets in `en.json` and `ar.json`; logical CSS direction classes only; RPC errors use `GP:<code>`.
- Vercel request bodies are limited to 4.5 MB, so file bytes never pass through a server action. The browser uploads straight to Supabase Storage.
- Hosted database changes go through migrations pushed with `supabase db push`.
- Access reuses the existing helpers: members who can access a client may read its knowledge; `can_edit_client` (strategist, admin, owner with access) may write it; viewers never write.

## 4. Approaches considered

How to store the profile:

- **A. One row per fact** (`client_facts`). Per-fact source and history; gaps are missing rows. Weaker typing.
- **B. Wide columns on `clients`.** Typed and simple to read, but a source and reference per field is awkward and each new field needs a migration.
- **C. A, plus a field registry in code.** Chosen by the owner. The database stays flexible; a registry in code defines each field's key, type, labels (en and ar), required flag and allowed values; Zod validates input against it. New fields are code changes, not schema changes.

Parsing location: in the request, server side, after a direct-to-storage upload. The alternative (a background worker) needs M3 infrastructure and is not worth pulling forward. Files above the size caps are rejected with a clear message.

## 5. Design

### 5.1 Data model

All new tables carry `agency_id` (denormalised, like `client_members`) and `client_id`, have RLS enabled, grant `authenticated` select only, and change through RPCs.

**`client_facts`**: `id`, `agency_id`, `client_id`, `field` (registry key), `value jsonb`, `source` (enum below), `source_ref` (jsonb: `{document_id}`, `{data_file_id}`, `{url, fetched_at}` or null), `contributed_by` (user), `updated_at`. Unique on `(client_id, field)`: the current value only. Overwrites and clears are written to `audit_events` through the existing `private.log_audit`, so history exists without a second table.

**Source labels** (enum, per spec): `verified`, `client_provided`, `from_document`, `from_data_file`, `from_website`, `assumption`, `ai_suggestion`, `missing`, `outdated`. `ai_suggestion` exists now so M3 needs no migration but nothing in M2 sets it.

**`client_documents`**: `id`, `agency_id`, `client_id`, `file_name`, `mime`, `size_bytes`, `storage_path`, `parse_status` (`pending`, `parsed`, `failed`), `parse_error`, `text_content` (extracted text), `page_count`, `uploaded_by`, `created_at`.

**`client_data_files`**: same file columns, plus `kind` (user-tagged: `ad_platform`, `analytics`, `crm`, `other`), `period_start`, `period_end`, `summary jsonb` (columns with detected type and masked flag, row count, numeric totals, date range), `masked_columns text[]`, and `parsed_preview jsonb` (the first rows, masked, for display).

**`website_snapshots`**: `id`, `agency_id`, `client_id`, `url`, `status` (`ok`, `failed`), `error`, `fetched_at`, `text_content`.

### 5.2 Storage

One private bucket, `client-files`. Object path: `{agency_id}/{client_id}/{uuid}-{sanitised file name}`. Storage policies on `storage.objects` allow select for members who can access the client named in the path, and insert and delete for those who can edit it, using the existing helpers on the path segments. Size caps (builder's call, adjustable in one constant): documents 10 MB, data files 25 MB. The bucket enforces the larger cap and the app enforces the per-kind cap and the allowed MIME and extension list.

### 5.3 Write path (RPCs)

- `set_client_fact(client, field, value, source, source_ref)`: validates that the caller can edit the client. A user may directly set `verified`, `client_provided`, `assumption`, `outdated` or `missing`. The system labels `from_document`, `from_data_file` and `from_website` require a `source_ref` that points at an existing document, data file or snapshot **of the same client**. The RPC rejects the label otherwise, so a label can never claim a source that does not exist. Field-level value validation is done by the app using the registry; the RPC checks size and that the field key matches `^[a-z_]{1,64}$`.
- `clear_client_fact(client, field)`.
- `register_client_document(client, path, name, mime, size)` and `register_client_data_file(..., kind, period)`: insert a `pending` row after the browser upload; verify the path prefix matches the agency and client.
- `finish_client_document(id, text, pages)` / `fail_client_document(id, error)` and the data-file equivalents: set the parse result. Only the uploader or a user who can edit the client may call them, and only on a `pending` row.
- `record_website_snapshot(client, url, status, error, text)`.
- `delete_client_document(id)` / `delete_client_data_file(id)`: remove the row and the storage object.
- Error codes reuse the existing `GP:` set. New codes (`file_too_large`, `unsupported_type`, `parse_failed`) are added to the README list and to `errors.ts` with translations.

### 5.4 Field registry (first version)

From spec 7.3: company, website, country or market, industry, sub-industry, business model (B2B, B2C, D2C, marketplace, hybrid), products and services with prices, ideal customers, objectives, budget, current channels, competitors, sales cycle, sales process. The registry marks which are **required for the gaps view** (builder's call: company, industry, business model, products and services, ideal customers, objectives). The existing `clients.name` and `clients.website` remain on `clients`; the registry treats `website` as a fact too, seeded from `clients.website` on read, not duplicated.

### 5.5 Parsing and masking

- **Documents:** PDF, DOCX, PPTX and TXT to plain text on the server with maintained pure-JS libraries (builder's choice; no native binaries because of Vercel). Scanned PDFs with no extractable text are marked `failed` with a clear reason; OCR is out of scope.
- **Data files:** CSV and XLSX parsed to rows. A column is masked when its header matches personal-data names (name, email, phone, mobile, address and Arabic equivalents) or when sampled values match email or phone patterns. Masked columns are replaced by counts of distinct values only. Summary, preview and everything stored contain no raw values from masked columns. The raw file stays in private storage.
- **Website:** the server fetches the entered URL plus up to a small, fixed number of same-site pages (builder's call: 5) with timeouts and a response size cap, extracts readable text, and records each URL and time. Only `http` and `https`, only public addresses: hostnames are resolved and requests to loopback, private, link-local and metadata ranges are refused, redirects are re-checked, and the cap applies to bytes. If a fetch fails, a `failed` snapshot says so and no fact is claimed.

### 5.6 Interface

The client page gets sections: **Profile** (form driven by the registry, with a source selector per field), **Documents**, **Data files** (kind and date range per file), **Website** (URL, "read now", the list of pages read), and **Gaps** (required fields with no value, labelled `missing` or `outdated`, and a count). Viewers see the same page read-only. Labels, errors and the Arabic layout follow the existing conventions. The clients list shows a small "n gaps" indicator.

### 5.7 Delivery order

Each step ends tested and shippable:
1. Facts, registry, profile form, gaps view.
2. Documents: bucket, storage policies, upload, parse.
3. Data files: upload, parse, summary, masking.
4. Website reading.

## 6. Tests

- **pgTAP:** isolation for every new table and for the storage policies (agency A cannot read or write B; an unassigned strategist cannot see an unassigned client's files; a viewer cannot write; nobody can set a `from_*` label without a valid reference of the same client; paths with a mismatched agency or client prefix are refused).
- **Unit:** field registry and validation, source-label rules, masking (headers, value patterns, Arabic headers), parsers on fixture files, the SSRF guard (private, loopback, metadata, redirect-to-private, non-http schemes), messages key parity.
- **e2e:** profile and gaps in both languages; upload a document and a CSV and see the masked summary; website reading against a local fixture server and a failure case; viewer is read-only.

## 7. Left to the builder

Parsing libraries; exact size caps and page limit (constants above are defaults); the personal-data header word list; the preview row count; table and bucket policy SQL; Arabic copy (the owner reviews Arabic wording before launch, per the parent spec); deletion of storage objects when a client or agency is deleted.

## 8. Calls made without the owner (change if wrong)

- Current value only in `client_facts`, history through the audit log.
- Required-for-gaps fields list in 5.4.
- Size caps 10 MB and 25 MB; 5 website pages.
- `ai_suggestion` in the enum now, unused in M2.
- No OCR for scanned PDFs.
