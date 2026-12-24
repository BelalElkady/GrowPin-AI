# Part 4: CRM and ERP connections

Status: approved by the owner on 24 Dec 2026, with approach A (a key the client creates). Parent spec: `2026-12-23-projects-team-office-design.md`.

**Why:** plans need real sales numbers. Today someone has to export a file and upload it, so most plans rest on assumptions, and an uploaded file is out of date within weeks.

**Goals:** connect a project's Odoo or HubSpot in a few minutes; give the AI team current sales totals; show where each number came from and how old it is.
**Non-goals:** writing anything back; copying customers, deals or invoices into GrowPin; a sales dashboard; Zoho and Salesforce in this step (they come second).
**Anti-goals:** a customer's name, email or phone reaching GrowPin's database or the AI; a wrong or partial total shown as complete; a broken connection stopping a run.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen by the owner)** | The client creates a key in their system and pastes it into GrowPin | Works for both systems without anyone's approval. The client follows a few steps, and Odoo keys expire |
| B | A "Sign in with…" button | Easiest for the client. HubSpot limits an app outside its marketplace to 10 customers, and Odoo needs a key anyway. Needed later for Zoho and Salesforce |
| C | A paid service in the middle | Many systems at once, for a monthly fee, and client data passes through another company |

## What the user sees

- **Where:** the Accounts step of the setup and the project page have a **CRM and ERP** section with Odoo and HubSpot. It can be skipped. Uploading a file stays available.
- **Connecting:** the steps to create the key are beside the form. After **Connect**, GrowPin checks the key and shows the totals it read: "Open deals: 42, worth 1,250,000 EGP. Do these look right?" This catches a key that sees only part of the data.
- **Connected:** the system, when it was last read, the totals, **Refresh now**, **Replace key** and **Disconnect**.
- **Needs attention:** a plain reason and what to do: the key was refused, the key has expired, the address does not answer, access to a part is missing, or the plan does not include outside access.
- **Who:** people who can edit the project connect and disconnect. Everyone with access to the project sees the status and totals. Nobody can see a key again after saving it.

### What the client does in HubSpot

1. A super admin, or someone with Developer tools access, opens Service Keys in HubSpot.
2. They create a key named GrowPin with read access to deals only.
3. They paste it into GrowPin.

HubSpot enforces that the key is read-only.

### What the client does in Odoo

1. Create a separate user named GrowPin. It may count as a paid user in their Odoo plan.
2. Give that user access to the sales data of all salespeople, not only its own. With "own documents only" every total would be zero.
3. Sign in as that user, create an API key with the longest period offered, and paste it into GrowPin with the Odoo address, the database name, the user's sign-in name and the key's expiry date.

**Odoo has no ready-made read-only sales role.** Every standard sales role can also change opportunities. So:

- GrowPin's Odoo code can call only a short fixed list of reading functions, and a test fails if anything else is added.
- The steps recommend a custom Odoo access group that can only read, made by the client's Odoo administrator.
- With a standard role, the screen says plainly: "This key could change data in Odoo. GrowPin only reads."

## Which systems and plans

| | Works with | Does not work with |
|---|---|---|
| Odoo | Versions 17, 18 and 19 on the **Custom** plan | One App Free and Standard: Odoo's pricing lists outside access only under Custom |
| HubSpot | All plans, as far as HubSpot's documents show | |

- Odoo's documents do not say whether the free self-hosted Community edition is limited. We try it and report what happens.
- Odoo 19 uses its new interface, and 17 and 18 the older one, which Odoo plans to remove from 2027–2028. GrowPin finds out which one answers.
- Expiry: Odoo 19 keys last three months at most, 18 has an expiry too, and 17 appears to have none.

## The numbers

Period: the last 12 full months plus the current month so far.

| Total | Odoo | HubSpot |
|---|---|---|
| Open pipeline by stage: count and value | Open opportunities | Open deals, for each pipeline |
| Won and lost by month: count and value | Closed opportunities | Closed deals |
| Win rate | Won ÷ (won + lost) | The same |
| Average sale | Won value ÷ won count | The same |
| Sales cycle | Average days from created to won | The same |
| Revenue by month | Confirmed sales orders, before tax | Not available. The value of won deals is shown under that name, not as revenue |
| Top 10 products and categories | Confirmed sales orders | Not in this step |

- Odoo adds up the totals itself, so no single deal is downloaded.
- HubSpot's documents show no way to ask for totals. The worker reads each deal's amount, currency, stage, pipeline and dates, adds them up in memory and keeps only the result. It does not ask for the deal's name and drops any field it did not ask for.
- Amounts keep their currency. Nothing is converted, and currencies are never added together.
- A rate from fewer than 20 closed deals is marked "few deals", and the agents are told not to build a target on it alone.
- An unavailable total says "not available" and why. It is never shown as zero.
- If a project has both systems, their totals stay separate, because the same sale may be in both.

## How the AI team uses them

- A run's saved context gains a **Sales figures** section: system, date read, period and totals. The run keeps the figures it started with.
- Numbers taken from it carry the existing "From client data" tag, with the system and date as their source.
- Stage and product names are text typed by others. They are shortened, emails and phone numbers in them are masked, and they are treated as data, never as instructions.
- No new agent and no extra AI calls. The section is at most 6,000 characters.

## Keeping them current

- Each connection is read once a day, and on **Refresh now** (at most once every 5 minutes).
- When a run starts and the figures are more than a day old, they are read again first, for at most 60 seconds. If that fails, the run continues with the last figures and their date.
- A failed read is tried again at the next housekeeping round. A refused key is not retried. After a refusal, or three days of failures, the connection is marked **Needs attention**, and the person who connected it is notified once.
- Reminders to renew an Odoo key go out 14 and 3 days before the expiry date the user entered.
- Figures older than 30 days are still given, marked as old.

## Privacy and safety

- The key and the Odoo sign-in name are kept in Supabase Vault. Only the worker reads them. They never appear in logs, errors or the browser after saving.
- GrowPin stores totals only, never deals, customers, contacts or salespeople.
- The Odoo address goes through the existing safe-fetch guard, must be `https`, and redirects are not followed, so the key cannot be sent somewhere else.
- **Disconnect** deletes the key and the totals. Finished reports keep the numbers they already used. Deleting the project deletes everything.
- Connecting, replacing, disconnecting and breaking are written to the audit log, without the key.
- The privacy page gains a section on these connections.

## How it is built

- **Database:** a new table, `client_systems`, on the pattern of `client_accounts`: one row for each project and system, holding the address, status, Vault reference, expiry date, latest totals, the date read and an error code. It is changed only through database functions. Tokens and address details are not readable by browsers. `client_accounts` stays separate because it is tied to Meta sign-in.
- **Reading:** `src/worker/systems/` has one small reader for each system with the same shape: check the key, return the totals. The calculations are plain functions tested alone. Zoho and Salesforce later add a reader and a sign-in button.
- **The website never calls Odoo or HubSpot.** It saves the key and asks for a check. The worker does it, and the page shows the result (README rule 17).
- **Scheduling:** in the worker's existing housekeeping. One connection failing never stops the others.
- **Context:** an optional field, so runs saved earlier still open.
- README gains a rule for these connections.

## Limits

- HubSpot: at most 3 searches a second (it allows 5 for the whole account), 200 deals a page. A search stops at 10,000 deals, so larger accounts are read in shorter date ranges.
- Above 50,000 deals in the period, the totals are marked incomplete, and the agents are told.
- Each request stops after 15 seconds, and a whole read after 5 minutes.

## Tests

- **Unit:** every total, including no deals, no lost deals, missing amounts, several currencies and few deals; the list of allowed Odoo functions; no name, email or phone in the result; every kind of failure; older saved runs.
- **Database:** who can connect, see and disconnect; other agencies and support access refused; the key never readable; the key gone when the row goes.
- **Browser, English and Arabic:** connect, wrong key, needs attention, replace, disconnect, skip in the setup. These use pretend Odoo and HubSpot servers.
- **Real systems:** a test Odoo and a test HubSpot, with totals compared by hand to the systems' own reports. Nothing goes live before this.

## To confirm on a real system first

These could not be settled from the documents:

1. Odoo 19: that the grouped-totals function can be called from outside. If not, the worker reads amounts, stages and dates only and adds them up, as with HubSpot.
2. Odoo: that a custom read-only group is enough for all the totals, and the longest key period a normal user can choose.
3. HubSpot: the exact permission for reading stage names, the names of the "won" and "closed" fields, and whether keys expire by themselves.

## Order of work

1. **Check** the three points above on test systems. The parts that do not depend on them can be built meanwhile, but nothing goes live before its check.
2. **HubSpot,** with the shared parts: table, screens, refresh, context.
3. **Odoo** 19, then 18 and 17.
4. **Later, with its own short design:** Zoho and Salesforce with sign-in buttons.

Each step is committed when its tests pass, and pushed only when the owner says so.

## Calls made for the owner (change any of these)

- HubSpot is built before Odoo: it is simpler, its key is truly read-only and it is not limited to one plan.
- A standard Odoo role is accepted, with the warning, instead of being refused.
- Only the latest totals are kept, with no history between readings.
- HubSpot has no revenue by product in this step.
- Everyone with access to the project can see the totals, including viewers.
- A run never waits more than 60 seconds for fresh figures.

## Needed from the owner

- Which Odoo plan and version the clients use. If most are on Standard, the Odoo connection will not work for them and the file upload stays their way in.
- A HubSpot test account and an Odoo test database, both without real customer data.
