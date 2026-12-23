# GrowPin design: projects, an AI team with a hierarchy, and a virtual office

Date: 2026-12-23. Status: approved by the owner. Plan for part 1: `docs/superpowers/plans/2026-12-23-projects-setup.md`.

## Context

Today a "client" starts as a name and a website, the rest of its data is optional and spread over tabs, and one Marketing Director hands work to a flat list of 10 specialists. Reports suffer when targets, budget, currency or period are missing. The owner wants GrowPin to feel like hiring a commercial department: brief it once through a guided setup, watch the team work, and get plans full of numbers and activities.

This document has two halves: **A. the overall spec** (five parts, built one at a time) and **B. the implementation plan for part 1**. Parts 2 to 5 each get their own detailed plan when we reach them.

---

# A. Overall spec

## Decided by the owner

- A client becomes a **project**. After creating one, the user goes through a one-way guided setup.
- Each person can **own one agency** and may still join others by invitation (the switcher stays).
- Setup: **essentials required, the rest skippable** with "I don't have this yet".
- The user picks the project's AI team. Hierarchy: Commercial on top; Marketing Manager, Sales Manager and Business Development under it; specialists under them.
- Managers do **real work, but only when needed**.
- CRM/ERP: Odoo, HubSpot, Zoho and Salesforce. Reports must be rich in numbers and activities.
- The virtual office is **full 3D**.
- Part 1 is built first.

## Goals, non-goals, anti-goals

- **Goals:** complete data before the first run; agents that ask for what is missing; visible, honest teamwork.
- **Non-goals:** writing back to CRMs, ERPs or social accounts (reading only); several clients inside one project; publishing posts.
- **Anti-goals:** made-up numbers presented as facts; an office that shows work that is not happening; losing any existing client's data; an unnecessary manager making a small task expensive.

## Approaches considered for "client becomes project"

| | Approach | Trade-off |
|---|---|---|
| **A (recommended)** | Keep the `clients` table and code names; change wording, web addresses, setup and team | No data move, low risk. Code says "client" where the screen says "Project" |
| B | Rename everything in the database too | Tidy names, but touches every access rule, function and test for no user benefit |
| C | New `projects` table under clients | Only useful if one client has several projects, which was not asked for |

## The five parts

**1. Projects and guided setup.** See half B.

**2. Team hierarchy and richer reports.**
- New agents: Commercial Director, Marketing Manager (takes over from the Marketing Director), Sales Manager, Business Development Manager, Sales Planner, Sales Enablement, Partnerships. The media buyer, designer and content creator are today's Paid Media, Creative and Content & Social.
- Flow: Commercial routes the request → the needed manager(s) brief their specialists → specialists work → the manager checks and combines → Commercial signs off → independent quality check. With one manager involved, Commercial's sign-off is skipped. A calendar goes straight to the content specialist, as today.
- New deliverables: sales plan, sales enablement kit, business development plan (partnerships, B2B or B2C). A go-to-market plan goes to Commercial first.
- **Required inputs per deliverable** (period, target, budget and so on) are a checklist in code, not left to the model. Anything missing is asked before paid work starts.
- Reports gain an **activities table** (activity, owner, week, cost, KPI, expected result) and a minimum number of figures. Every number keeps its origin tag.
- A finished calendar that passed its quality check goes onto the Content board automatically as drafts. The board already exists; today this takes a manual click.
- The $2 cost ceiling per run is measured again and reset, because managers add AI calls.

**3. Virtual office (3D).**
- Built with three.js and react-three-fiber, loaded only when the office is opened. Models are served from our own site.
- Every movement comes from a real step: queued = walking over with a brief, running = typing at the desk, completed = walking back to report, waiting = hand raised with the question, failed = a warning above the desk. Finished runs can be replayed.
- The current diagram stays as the fallback for weak devices, reduced-motion settings and screen readers.

**4. CRM and ERP connections.** One shared connection framework, then Odoo and HubSpot, then Zoho and Salesforce.
- Read-only. Keys live in Supabase Vault and only the worker reads them, like today's social accounts (rule 27).
- Only totals reach the agents (pipeline by stage, win rate, sales cycle, revenue by month and product), never names, emails or phone numbers (rule 13).
- An Odoo address typed by a user goes through the existing safe-fetch guard (rule 14).

**5. More social accounts.** First take Instagram and Facebook live, then use them for strategy and marketing plans, not only calendars. Then LinkedIn, TikTok, X and YouTube, as each platform's approval allows.

## Needed from the owner

- Part 4: developer accounts for HubSpot, Zoho and Salesforce; a test Odoo database. Confirm which Odoo plans allow API access.
- Part 5: Meta Business Verification and App Review. **Start now**, because approval depends on Meta. No live Meta call has been made yet.
