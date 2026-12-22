# GrowPin AI: SaaS Design

**Date:** 2026-11-16
**Status:** Draft for owner approval
**Source requirements:** *GrowPin AI Agency Operating System, Business Requirements Document v1.0* (Nov 15, 2026), referred to below as "the BRD", plus the decisions recorded here.
**Prior art:** the Lovable-built prototype at `C:\Users\Belal\Downloads\growpin-ai\growpin-ai`, referred to below as "the prototype".

Items marked **[builder's call]** are decisions made during design that the owner did not make directly. They can be changed without going back to the owner. Everything else was decided by the owner.

---

## 1. Intent

GrowPin is a **subscription SaaS for marketing agencies**. The first market is Egypt and the wider Arab region. Agencies use it to produce better lead-generation and sales work for **their clients**. A team of AI agents (a Marketing Director, specialists, a Commercial Consultant and an independent QA reviewer) turns rich client data into **visual, evidence-labelled reports**. The agency reviews each report and delivers it **under its own brand**.

Why build it: the owner will sell it. The prototype proved the agent workflow, but it was built for internal use. It runs only while a browser tab is open, it produces long prose, it lives on a Lovable-managed database the owner does not control, and it has no working billing.

What success looks like: an agency signs up, adds a client with real data, runs a deliverable, closes the tab, gets notified, opens a clear visual report with charts it can trust, edits it, and shares it with its client under its own logo. Then it pays for a subscription.

## 2. Users

| Who | What they do |
|---|---|
| **Agency owner/admin** | Signs up, sets up the agency workspace and brand kit, invites the team, manages billing. |
| **Strategist** (agency staff) | Adds clients and their data, runs deliverables, reviews and edits reports, shares them. |
| **Viewer** (agency staff) | Reads the clients and reports they're assigned to. Cannot run, edit or share. |
| **Agency's client** (no account) | Opens a shared report link or receives a PDF. Sees only the agency's brand. |
| **Platform admin** (GrowPin) | Manages agents, prompts and models, plans and prices. Monitors AI cost and margin per agency. |

Agency roles (owner, admin, strategist, viewer), the per-client assignment of non-admin members, invitations and last-owner protection carry over from the prototype's tested design. New platform sign-ups own only the agency they create. They never receive platform-admin rights (BRD BR-02, BR-03).

## 3. Goals, non-goals, anti-goals

**Goals (first release)**
1. Agency workspaces with team roles, invitations and strict isolation between agencies and between clients.
2. A client knowledge base: structured profile, document uploads, CSV/Excel data uploads and real website reading, with every fact labelled by source.
3. Four deliverable types plus a custom brief, run by the agent team on the server, which survives a closed browser.
4. Visual reports: number tiles, charts and a roadmap on top, specialist detail below. Every number is tagged by origin.
5. Agency editing of reports before sharing. White-label PDF export and share links.
6. A full Arabic and English interface (Arabic right to left), with an output-language choice per run.
7. A dark theme by default, plus a light theme.
8. Subscription plans with a free trial, usage limits and per-run AI cost tracking. Payments in EGP (Paymob) and USD (Paddle).

**Non-goals (not in the first release)**
- Live connections to ad accounts, analytics or CRMs (BRD §12). Data comes in by upload.
- Publishing to social platforms, sending messages, or updating CRMs (BRD FR-24, BR-14).
- The other deliverable types (sales pipeline playbook, pricing review, marketing audit). The engine must make adding them a configuration-plus-layout job, not a rewrite.
- Kanban task boards and Later-style editable scheduling calendars. The content calendar is a read-only view inside the report. **Replaced** for editable calendars by [Agency work and client approvals](2026-12-22-agency-work-and-approvals-design.md): posts are now edited on a content calendar. Task boards follow in part 2 of that design.
- Client logins. Clients see shared links only.

**Anti-goals (failure even if it "works")**
- **A chart that shows an invented number as a fact.** Every number must carry its origin (BRD BR-05, BR-09).
- An agent implying it read a website, an ad account or a file that it did not actually read (BR-06).
- One agency seeing another agency's data, or a viewer running or editing work (BR-01).
- A run marked complete or passed when a required step failed, or QA passing work that couldn't be done responsibly (BR-10, BR-11, BR-12).
- AI costs per run that nobody can see, so plans silently lose money.
- Arabic that reads like machine-translated English, or a right-to-left layout with broken charts and tables.
- GrowPin branding leaking onto white-label reports, PDFs or share pages.

## 4. Constraints

- **AI provider: OpenRouter only.** All model calls go through one server-side module. Keys never reach the browser (BR-04).
- **Database: Supabase**, in a **new project owned by the owner**. The prototype's database (`jsbvnsnaaqfvelbxfzqh`) is managed by Lovable Cloud and is not in the owner's Supabase account.
- The business is registered in Egypt, and customers pay in EGP and USD.
- The BRD's business rules (BR-01 to BR-15), workflow status model (§8.3) and failure-handling rules (§8.4) still apply.

## 5. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Evolve the prototype's code: swap the AI gateway, move the database, add a background runner, restyle. | Keeps tested isolation and workflow logic. But the core assumes prose output, the UI is being redesigned anyway, the code is dense generated output tied to Lovable packages, and most of it would be rewritten under old constraints. |
| **B (chosen)** | **Fresh build in Next.js + TypeScript on the owner's Supabase, with durable background jobs and OpenRouter, reusing the prototype's proven designs.** | Built for structured output, Arabic and English, and background execution from day one, on standard tools. Costs more upfront work before the first run works again. |
| C | Fresh build with a separate Python AI service. | Python has better file-parsing libraries, but it means two languages and two deployments for a small team. Not worth it. |

**The owner picked B.**

## 6. What carries over from the prototype

**Clean start** (decided by the owner): no users, agencies, clients or past runs migrate. Only the prompts move over.

Reuse the design and tests, not the code:
- **Isolation model:** `company_role`, `current_workspace`, `can_access_client` and `can_edit` RLS helpers. Workspace-move prevention. Cross-client reference triggers. Invitation acceptance bound to a confirmed email. Rewrite these as readable, tested migrations.
- **Workflow rules** from `src/lib/workflow.ts` and its tests: plan parsing that rejects unknown agents, dependency ordering with cycle detection, the max-3-attempts retry cap, required-section validation, "failed output never counts", and the final deliverable kept as integration text plus a verbatim specialist appendix.
- **Evidence-aware client context** (`src/lib/client-fields.ts`): provenance labels and unconfirmed-source flags.
- **Agent prompts:** the 12 roles' active prompts live in the prototype's Lovable-managed database (`agents`, `prompt_versions`). **The owner must export them** (for example by asking Lovable to dump both tables as JSON or SQL). They become the starting prompts, upgraded to return structured data (§7.5) and to work in Arabic.
- **Lessons from the Phase 4 testing:** consolidation must not reproduce specialist sections (truncation); QA wrongly passed an impossible task instead of returning Blocked; the Director omitted an explicitly requested specialist (Content) and must not do that (FR-22).

## 7. Product design

### 7.1 Structure

`Agency workspace → Clients → Runs → Reports`. A user can belong to several agencies and switches between them. Clients belong to exactly one agency, and data never moves between agencies.

### 7.2 App shell and look

- **Navigation (sidebar):** Home, Clients, Deliverables, Runs, Brand kit, Team, Billing, Settings. A run-usage meter for the current plan sits at the sidebar's foot.
- **Home:** counts (active clients, running now, awaiting review, shared), recent deliverables with status, and a "clients missing data" list that nudges agencies to fill gaps.
- **Theme:** dark by default with GrowPin yellow (`~#F5EF42`) on near-black, plus a light theme. The user's choice persists. Charts get palettes tuned for both themes.
- **Language:** a full English/Arabic switch, persisted per user. Arabic uses a mirrored right-to-left layout, including sidebar, tables, charts (axes and legends mirror where meaningful) and the calendar view.
- Visual references the owner gave: HubSpot, Hootsuite, Later, which means clean, data-forward and friendly. The picked mockup is in `.superpowers/brainstorm/` (`app-shell.html`, option C).

### 7.3 Client knowledge base

Each client has:
1. **Profile (structured):** company, website, market or country, industry and sub-industry, business model (B2B, B2C, D2C, marketplace, hybrid), products/services with prices, ideal customers, objectives and budget, current channels, competitors, sales cycle and process.
2. **Documents:** PDF, DOCX, PPTX and TXT (brand guides, past reports, sales decks, call notes). Each is parsed to text and stored privately.
3. **Data files:** CSV and XLSX exports from ad platforms, analytics or a CRM. The user tags each file's kind and date range. The system parses it into tables and keeps a summary (columns, row count, totals) that agents can read.
4. **Website reading:** the user enters a URL, and the server fetches the homepage plus a limited set of same-site pages, extracts readable text, and records which URLs were read and when. If fetching fails, the system says so and nothing is claimed.

**Personal data** [builder's call]: data files (especially CRM exports) can contain names, emails and phone numbers. When parsing, columns detected as personal data are **masked before any content reaches a model or a digest**. Agents work from aggregates (counts, rates, sums by segment or date), which is all the deliverables need. The raw file stays in private storage, readable only by authorized agency users. OpenRouter calls use its provider settings that exclude providers which train on or retain prompts, where available. Legal review of Egypt's PDPL and Gulf data-transfer rules happens before public launch (milestone 7).

**Every fact carries a source label** (BRD FR-06): `verified`, `client_provided`, `from_document` (with document ref), `from_data_file` (with file ref), `from_website` (with URL and date), `assumption`, `ai_suggestion`, `missing` or `outdated`. Missing fields stay visible as gaps, never silently filled.

**How agents use large material** [builder's call]: at upload, each document and data file gets an AI-written **digest** (key facts, each with its source reference) stored next to it. Runs pass the profile plus relevant digests. Steps can also pull specific passages through Postgres full-text search over the parsed text. This avoids a separate embeddings provider in v1, since OpenRouter is the only AI provider. The builder may add vector search later if retrieval quality demands it.

### 7.4 Running a deliverable

The user picks a **client**, a **deliverable type** (or custom brief), an **output language** (Arabic or English), and optionally writes a brief and constraints. Then they start the run. **Runs are server-side**: the user can leave, and gets an in-app notification plus an email when the run finishes or needs input.

**Deliverable types (v1):**

| Type | Core agents (always) | Typical extra agents (Director decides) | Report highlights |
|---|---|---|---|
| 90-day lead generation plan | Strategy, Paid Media, CRM & Automation, Commercial | SEO, Content, B2B Sales, Analytics, CRO | Lead funnel, budget split by channel, 90-day roadmap, KPI tiles |
| Go-to-market plan | Strategy, Commercial | Paid Media, SEO, Content, B2B Sales, Creative | Segments and positioning, channel priority, launch timeline |
| Paid ads campaign plan | Paid Media, Creative | Analytics, CRO, Commercial | Campaign structure, budget by platform, creative test matrix |
| Content & social calendar | Content & Social, Creative | SEO, Paid Media | Content pillars, posting mix by channel, month calendar view |
| Custom brief | (Director decides) | any | Generic layout: tiles + sections; charts only if data is returned |

The "core agents" lists are starting values **[builder's call]** and are stored as configuration per deliverable type, editable by the platform admin.

**Workflow (BRD §8.2):**
1. **Intake:** snapshot the client context and brief, so the run is reproducible.
2. **Plan:** the Director produces a JSON plan: objective, gaps, assumptions, clarifying questions, and agents with tasks, dependencies and rationale. The plan must include the type's core agents and every agent the user explicitly requested, or explain each omission (FR-22). The Commercial Consultant joins whenever pricing, revenue, margin, conversion or qualification materially matters (FR-11).
3. **Clarification (optional):** if the Director needs answers it can't responsibly assume, the run pauses as *Waiting for input*.
4. **Specialists:** each runs with the relevant context and its dependencies' outputs. Independent specialists **run in parallel** [builder's call], and dependent ones wait.
5. **Consolidation:** the Director writes the integration narrative and **merges the specialists' structured data into one report spec** (§7.5). Specialist sections are kept verbatim as appendices, never re-generated.
6. **QA:** an independent agent reviews the actual final report (narrative and numbers) against the brief and the evidence, and returns **Pass**, **Needs Revision** or **Blocked** with specific issues. Blocked means a critical dependency makes responsible completion impossible. **An honest refusal to fabricate is not a Pass** (BR-10, BR-11). QA also checks that every number tagged as client data actually matches the client data.
7. **Revision:** for Needs Revision, the user (or an automatic first pass, **[builder's call]**: at most one automatic revision) sends it back with the QA findings, and the result is reviewed again.
8. **Done:** the report is saved with full history: the plan, every step's input and output, agent and prompt versions, models, cost and QA.

**Statuses (BRD §8.3).** A run is one of: Draft, Queued, Running, Waiting for input, Needs revision, Blocked, Failed, Cancelled, Completed. A step is one of: queued, running, completed, failed, incomplete (truncated or invalid output), skipped (with reason), blocked, cancelled. These are never conflated. A run can't be Completed if a required step failed, was skipped without justification, or is blocked.

**Failure handling (BRD §8.4).** At most **3 attempts per step**, enforced server-side. Retries are idempotent, so no step ever runs twice in parallel and completed steps are never re-billed. Successful prior outputs survive a failure. "Retry failed step" is distinct from "re-run". Provider rate limits and timeouts are handled with backoff inside the attempt budget, and are tested with fault injection.

**Concurrency:** each agency has a limit on runs executing at once **[builder's call; set per plan]**. Extra runs wait as *Queued*.

### 7.5 Structured agent output

Every agent returns **two parts**: a Markdown narrative and a **JSON data block** validated against a schema (Zod). The schema is shared by all agents, and each deliverable type declares which parts it expects:

- `metrics[]`: label, value, unit, period, **origin** (`client_data` | `target` | `assumption` | `benchmark` | `unknown`), source reference (profile field, document, file or URL) and a short rationale for targets and assumptions.
- `charts[]`: a chart type from a fixed set (funnel, bar, stacked bar, line, donut, table), title, series with values, and the **origin of each series**.
- `roadmap[]`: workstream, item, start week, end week, owner (agent or role), dependency.
- `calendar[]` (content type only): date, channel, format, topic or pillar.
- `risks[]`, `assumptions[]` and `data_gaps[]`.

Invalid or missing JSON makes the step **incomplete** (retryable), never silently accepted. Numbers the agent can't ground are emitted as `unknown` with the data that would resolve them. "Benchmark" figures must name their basis and are shown with a distinct tag.

**Model output length:** steps must stay within output limits. Consolidation produces only the narrative and the merged spec (the prototype's truncation lesson). Maximum token settings and the model per agent are configuration.

### 7.6 The report page

- **Top:** 3–4 KPI tiles, 2–3 charts, roadmap (or calendar for the content type), all drawn from the report spec. Each value shows its origin tag: *from client data*, *target*, *assumption*, *benchmark*, *unknown – needs X*, *edited by agency*.
- **Below:** the integration narrative, then collapsible specialist sections, the Commercial review, and QA findings.
- **Header:** QA verdict, client, type, language, date, and an "Evidence & limitations" panel (what data was used, what was missing, which website pages were read).
- **Editing:** strategists can edit narrative text, tile and chart values and labels, and roadmap items before sharing. Any edited number's tag becomes **"edited by agency"**. Edits create a new report version, and earlier versions remain viewable. Editing does not re-run QA, and the report shows that it was edited after QA.
- The chosen mockup is `deliverable-style.html`, option A, in `.superpowers/brainstorm/`.

### 7.7 Sharing and white-label

- **Brand kit** (per agency): logo (light and dark versions), primary and accent colors, agency name, contact line and footer text.
- **Share link:** a read-only page at a hard-to-guess token URL, branded with the agency's kit and **no GrowPin branding**. The agency can revoke it, give it an optional expiry date, and see when it was last opened. It shows a chosen report version and exposes nothing else (no other reports, no client data beyond the report).
- **PDF export:** the same branded report as a PDF with charts, rendered by a headless browser on the server **[builder's call]**, which gives correct Arabic shaping and right-to-left layout.
- Client-facing outputs use a **light background** regardless of the app theme.

**What the agency's client sees** (decided by the owner):
- **Number tags stay visible** in client-friendly wording: *Target*, *Estimate* (assumption or benchmark), *Needs data* (unknown). Client-data numbers carry no tag or a subtle "From your data". This keeps the "no invented number shown as fact" rule true outside the app.
- **Hidden from the client:** the QA verdict, QA findings, "edited by agency" marks, prompt and agent internals, cost.
- **Shown:** a short **"Data used & limitations"** section, a simplified version of the evidence panel.
- **Specialist appendices:** the agency chooses per share link or PDF whether to include them. The default is off.
- **Sharing requires QA Pass.** A strategist may override for a Needs Revision report after a clear warning, and the override is written to the audit log. Blocked reports can't be shared.
- Whether the white-label share pages use a GrowPin domain or the agency's custom domain is left to the builder. A neutral, unbranded domain is the v1 default.

### 7.8 Languages

- Interface strings live in translation files (English and Arabic). Dates, numbers and currency follow the active locale.
- Output language is set per run. Prompts carry an explicit instruction and examples for marketing-grade Arabic (Modern Standard Arabic by default, **[builder's call]**). Agents keep proper nouns, brand names and platform names in their original form.
- Prompt testing covers both languages for every deliverable type.

### 7.9 Plans, billing and cost

- **Plans** (prices and allowances set by the owner, stored in the database and editable by the platform admin): limits on **runs per month**, **active clients** and **team seats**, and possibly concurrent runs. Example only: Starter 5 clients, 3 seats, 30 runs. Agency 25 clients, 10 seats, 150 runs.
- **Free trial:** a small run allowance with no card **[builder's call: e.g., 14 days or 3 runs, whichever first]**.
- **What uses up a run** [builder's call; the owner may adjust]: a run counts once, **when it starts**. It is **refunded automatically** if it ends *Failed* or is *Cancelled* before any specialist step completes. *Blocked* runs count, because the agents did the work and found a real gap. Step retries, the one automatic revision, resuming after *Waiting for input*, and **one user-requested revision per run** are free. Later revisions count as a new run. Trial runs follow the same rules.
- **Manual plan grant:** the platform admin can assign any plan to an agency without payment (pilots, partners, early customers). This ships with entitlements in milestone 3, so pilots don't wait for milestone 6.
- **Entitlements are enforced server-side** before starting a run, adding a client or inviting a member. Hitting a limit shows a clear upgrade path, never a silent failure.
- **Payments:** a provider-neutral billing layer (subscriptions, invoices and statuses in our database) with two adapters: **Paymob** (EGP) and **Paddle** (USD). Provider webhooks update subscription status. The **provider follows the currency the agency picks at checkout** (EGP → Paymob, USD → Paddle). Switching means cancelling and subscribing again. **[builder's call]** Paddle is merchant of record and handles tax and recurring charges itself. For Paymob, use its native subscription or recurring feature if available. Otherwise our billing layer charges saved card tokens on schedule, retries failed payments (dunning) and handles plan changes at the next renewal (no proration in v1). Before milestone 6 starts: verify both providers' current terms for Egyptian sellers, and the owner confirms Egyptian VAT and e-invoicing obligations for EGP sales with an accountant.
- **AI cost tracking:** every model call records model, input and output tokens and **actual cost from OpenRouter's response**. Costs roll up per step, run, client, agency and month. The platform admin sees cost against revenue per agency, and can set a cost ceiling per run that fails the run safely when exceeded **[builder's call]**.

### 7.10 Platform admin

- Agent registry: the 12 roles, active flag, model per agent (any OpenRouter model ID), max tokens, temperature, and **versioned prompts** with one active version. Rollback is possible. Prompts are never sent to agency users' browsers.
- Deliverable type configuration: core agents, expected output parts, report layout key.
- Plans and prices.
- Monitoring: runs by status, failure and retry rates, QA verdict mix, cost per run, agency and model, plus the operational metrics in BRD §13.
- **No access to agencies' client data by default** [builder's call]: platform admins see metadata (counts, statuses, costs, error codes), never client profiles, documents, step outputs or reports. For support, an agency owner can grant **time-limited support access** (for example 72 hours) to one client. It is visible to the agency, revocable, and every view is audit-logged. Support access ships in milestone 7. RLS is designed for it from milestone 1.

## 8. Architecture [builder's call, within approach B]

- **Web app:** Next.js (App Router) + TypeScript. Tailwind with a component library that supports right-to-left layout (e.g., shadcn/ui with logical properties). `next-intl` (or equivalent) for i18n. A charting library that handles right-to-left layout and theming well (e.g., Recharts or ECharts, chosen by the builder).
- **Data:** the owner's new Supabase project: Postgres with **RLS on every table**, Auth (email/password plus Google sign-in), private Storage buckets laid out by agency and client.
- **Background jobs:** **Trigger.dev**. One task per workflow run orchestrates steps, with each step a child task. Idempotency keys per step and attempt, retry policy matching §7.4, and per-agency concurrency queues. The same job system handles document parsing, website reading, digests and PDF rendering.
- **AI:** one server module wrapping OpenRouter: model per agent, structured-output validation, streaming, timeout, typed errors (not configured, rate limited, credits, refused, upstream, network), usage and cost capture, and no browser exposure.
- **Email:** a transactional provider (e.g., Resend) for invitations, run-finished notifications and billing emails.
- **Hosting:** Vercel (web), Trigger.dev Cloud (jobs) and Supabase Cloud, all in EU regions close to Egypt. Swappable later.
- **Audit log** (FR-23): actor, action, target, authorization outcome and timestamp for sensitive operations (role changes, sharing, billing, prompt changes, run start and cancel).

## 9. Data model (outline)

`profiles`, `agencies` (workspaces), `agency_members` (role), `invitations`, `user_preferences` (current agency, language, theme), `clients`, `client_members` (assignments), `client_facts` (field, value, source label, reference, contributor, updated), `client_documents`, `client_data_files`, `website_snapshots` (URL, fetched_at, text), `digests`, `deliverable_types`, `agents`, `prompt_versions`, `runs` (client, type, language, brief, context snapshot, plan, status, cost), `run_steps` (agent, prompt version, model, inputs ref, output narrative, output data JSON, status, attempt, error, tokens, cost, timings), `reports` and `report_versions` (spec JSON, narrative, edited flags), `qa_reviews`, `share_links`, `brand_kits`, `plans`, `subscriptions`, `usage_counters`, `payments`, `notifications`, `audit_events`. The builder owns exact columns.

## 10. Quality and acceptance

- **Isolation tests** run automatically against the database: a user from agency A can't read or write anything of agency B. A non-assigned strategist can't see unassigned clients. A viewer can't run, edit, share or invite. Nobody can self-escalate. Share links expose only their report version.
- **Workflow tests:** status rules, retry cap, idempotency, parallel and dependent ordering, and failure preservation. Fault injection for rate limits, timeouts and truncated or invalid JSON.
- **Agent evaluation set:** fixed sample clients (at least B2B SaaS, D2C fashion, local services such as a clinic; data-rich and data-poor) × four deliverable types × two languages. Checks: no invented `client_data` numbers, explicit-request compliance, correct Blocked verdict on an impossible brief, and charts rendered from valid data. **The owner personally reviews and signs off Arabic output quality** for each deliverable type before launch.
- **End-to-end tests** for sign-up → agency → client → upload → run → report → edit → share → PDF, in both languages and themes.
- **Before public launch** (BRD §16): independent penetration test, load test at the expected concurrency, backup and restore drill, and defined retention and deletion policies.

## 11. Milestones

Each milestone gets its own implementation plan and ends usable and tested.

1. **Foundation:** repo, Supabase project and migrations, auth, agencies, roles, invitations, isolation tests, app shell, dark and light themes, English and Arabic with right-to-left layout.
2. **Client knowledge base:** profile with source labels, document and data-file uploads with parsing and digests, website reading, gaps view.
3. **Agent engine:** OpenRouter module, agent registry and imported prompts, Trigger.dev workflow, Director, specialists, Commercial and QA, statuses, retries, clarification, notifications, cost tracking, run history. Also basic plans, entitlement checks, run counting and **manual plan grants**, so pilots can run before payments exist.
4. **Visual reports:** structured outputs, four deliverable types and custom, report page, editing and versions, evidence panel.
5. **Sharing and white-label:** brand kit, share links, PDF export.
6. **Billing:** self-serve checkout, trial, usage meter, Paymob and Paddle adapters, renewals and dunning, admin cost and margin dashboard.
7. **Launch hardening:** evaluation set in both languages, security review and penetration test, load test, monitoring, backups, legal pages.

## 12. Inputs needed from the owner (not blocking design approval)

- Export of the prototype's `agents` and `prompt_versions` tables (needed by milestone 3).
- Plan names, prices (EGP and USD) and allowances (needed by milestone 6).
- Paymob and Paddle merchant accounts (needed by milestone 6).
- Accounts for the new Supabase project, Trigger.dev, Vercel, OpenRouter and an email provider (needed by milestone 1 or 3).
- Confirmation of Egyptian VAT and e-invoicing obligations from an accountant (needed by milestone 6).
- Arabic output review for each deliverable type (milestones 4 and 7).
- No target launch date or team size was set. The milestone order assumes one builder working sequentially. Pilot agencies can start once milestone 4 is done, using manual plan grants.
