# Part 2: team hierarchy and richer reports

Status: approved on 24 Dec 2026. Release 1 (hierarchy) is live; release 2 (new work) and release 3 (numbers) are built, not live. Still to do before releasing them: measure the $2 ceiling on a real run. Parent spec: `2026-12-23-projects-team-office-design.md`.

**Why:** the owner wants GrowPin to feel like hiring a commercial department, with reports full of numbers and activities. Today one Marketing Director plans everything, and a go-to-market plan uses only two specialists.

**Goals:** managers who do real work when needed; new sales and business development work; missing inputs asked before the run; more figures and a list of activities in every plan.
**Non-goals:** the 3D office (part 3), CRM data (part 4), publishing posts.
**Anti-goals:** invented numbers to reach a minimum; a manager added to a job that does not need one; breaking a run that has already started.

Measured on 24 Dec 2026 (live): 7 runs, 0.002 to 0.042 USD each; of the 6 that finished, 2 passed the quality check, 3 needed revision and 1 was blocked.

## Roles

| Role | On screen | Agents behind it |
|---|---|---|
| Lead | Commercial Director | `commercial_route` (planner), `commercial_signoff` (consolidator) |
| Manager | Marketing Manager | `director_plan`, `director_consolidate` (renamed on screen, keys kept) |
| Manager | Sales Manager | `sales_brief`, `sales_combine` |
| Manager | Business Development Manager | `bizdev_brief`, `bizdev_combine` |
| Marketing | Strategy, Paid Media, SEO, Content & Social, Creative, CRO, Analytics | unchanged |
| Sales | B2B Sales, CRM & Automation, **Sales Planner**, **Sales Enablement** | two new |
| Business development | **Partnerships** | new |
| Under Commercial | Commercial Consultant | unchanged, always on the team |

Managers are not chosen on the team screen: one joins when a run needs its department.

## Flow

1. **Route.** Fixed deliverables: code picks the managers from the departments of their agents. Go-to-market and custom: the Commercial Director reads the brief first and writes one direction for each manager.
2. **Brief.** The needed managers plan in parallel, each for its own specialists only. Their questions are merged and asked once.
3. **Specialists** work, as today, by dependency.
4. **Combine.** Each manager checks its specialists' work and writes its department's part.
5. **Sign-off.** Only with two or more managers: the Commercial Director settles conflicts and writes the final report. The departments' parts follow it.
6. **Quality check**, independent, with at most one revision by whoever wrote the final report.

A calendar keeps today's flow. `runs.flow` (1 for existing runs, 2 for new ones) keeps started runs and their re-runs on the flow they began with.

## Deliverables

| Deliverable | Always | Also when on the team |
|---|---|---|
| Go-to-market | strategy, commercial, sales_planner | paid_media, content_social, partnerships |
| Sales plan (new) | sales_planner, commercial | b2b_sales, crm_automation |
| Sales enablement kit (new) | sales_enablement | b2b_sales, creative |
| Business development plan (new) | partnerships, commercial | b2b_sales, sales_planner |
| Lead generation, paid ads, calendar, custom | unchanged | |

A new column `deliverable_types.optional_agents` holds the last column. Projects with "everyone" on the team get the new agents by themselves; a chosen team is offered them.

## Required inputs

A checklist for each deliverable, kept with it in the database (`deliverable_types.required_inputs`) so the start dialog and `start_run` read the same list: period, target, budget and currency; also sales cycle and sales process for sales work. Lead generation is always 90 days, so it does not ask for the period; the enablement kit asks only for currency, sales cycle and sales process; a calendar has its own questions; a custom brief is asked about by the managers. The start dialog shows only what the profile lacks. An answer is saved to the profile. "I don't know" is allowed and is passed on as unknown. `start_run` checks it too.

## Report

- `activities`: activity, owner, start and end week, cost, KPI, expected result, each figure with its origin. Shown as a table, editable, and included in the PDF, deck and shared page.
- Asked for in every plan: at least 6 headline figures, 3 charts and 10 activities. A short answer is sent back once with what is missing. A figure without evidence is "Needs data", never invented.
- Code adds up the activity costs and compares them with the budget; a mismatch is sent back.
- A calendar that passes its quality check goes to the Content board as drafts by itself, once. Otherwise the button stays.

The 2 USD ceiling stays: it is about 50 times the dearest run so far. It is measured again before release.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (recommended)** | A manager's brief and combine steps only for departments the run needs; code routes fixed deliverables | Predictable and cheap; two or three more AI steps on cross-department plans |
| B | All managers on every run | Looks fuller; slower, and managers with nothing to say pad the report |
| C | Managers in name only, over today's single director | Quickest; the owner asked for real work |

## Release order

1. **Hierarchy:** roles, flow 2, run diagram, team screen.
2. **New work:** three specialists, three deliverables, the input checklist, the new go-to-market.
3. **Numbers:** activities, minimums, budget check, calendar to the board.

Each is built test-first, with pgTAP, unit and e2e tests in both languages, and released only with the owner's go-ahead. Release 1 is tried with the real models on a test project before release 2 starts.
