# Agent evaluation set

The spec (section 10) asks for a fixed evaluation set before launch: sample clients across three
kinds of business, data-rich and data-poor, through the four deliverable types in both languages,
with automatic checks and the owner's own sign-off of the Arabic output.

## What is in it

- **Clients** (`cases.ts`): Nimbus CRM (B2B software), Lina Atelier (D2C fashion), Sahel Dental
  Clinics (local services), each in a data-rich and a data-poor version (`saas_rich`, `saas_poor`,
  `fashion_rich`, `fashion_poor`, `clinic_rich`, `clinic_poor`). Every number in a rich profile is
  written in the file, because the checks compare the agents' "client data" claims against exactly
  those numbers.
- **Cases:** 6 clients x 7 deliverables (90-day lead generation, go-to-market, paid ads, content
  calendar, sales plan, sales enablement kit, business development plan) x 2 languages = 84 runs, plus two special cases: an impossible brief (must end Blocked)
  and an explicit request for two specialists (must be planned or explained).
- **Checks** (`checks.ts`, unit tested in `tests/unit/eval-checks.test.ts`):
  1. no `client_data` figure that is not in the client's data (or that names no source);
  2. every explicitly requested specialist and every core agent is planned, or its omission explained;
  3. an impossible brief ends Blocked; an ordinary one is not blocked;
  4. every chart can be drawn (data present, finite, not empty); odd shapes are warnings;
  5. the report is written in the requested language;
  6. the report has the parts its deliverable should have (figures, roadmap or calendar, charts).
  A **fail** is a defect; a **warn** is a judgment call to look at.

## Running it

Local stack only (it creates an agency, clients and runs):

```
npx supabase start
# set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status`) and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run eval                 # the quick set: 11 runs
npm run eval -- --full       # all 86 runs
npm run eval -- --only saas_rich.lead_gen_90.ar,impossible.lead_gen_90.en
```

- **Without** `OPENROUTER_API_KEY` the fake model answers. That only proves the harness works (the
  fake model fails the checks on purpose: it claims numbers no client has).
- **With** `OPENROUTER_API_KEY` set to a key with a spending limit, the real models answer and the
  command prints the cost. As a guide, budget a few dollars for the quick set and tens of dollars
  for the full set, depending on the models chosen in the admin panel. Set the models the way you
  will launch (not the cheap test model) before a real run.
- Results land in `eval/out/<time>/` (not committed): `summary.md`, `results.json`, one file per
  case (checks, narrative and the report data) and `arabic-review.md`.
- The exit code is 1 when a real run has a failed check.

## The Arabic sign-off (yours)

Open `arabic-review.md` after a `--full` run. For each deliverable type, read the Arabic output and
tick the four boxes under it (natural Arabic, right terms and tone for the industry, correct
numbers and labels, approved). Keep the signed-off file with the launch records. Re-run and re-read
after any change to agent prompts or models.

## When to run it

Before launch, and again after changing prompts, models or the report schema. It is not part of the
automatic test suite because real runs cost money and take minutes.
