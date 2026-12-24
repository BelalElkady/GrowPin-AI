# The Sales and Business Development Managers do the work themselves

Status: approved by the owner on 24 Dec 2026. Changes `2026-12-24-team-hierarchy-design.md`.

**Why:** the client reviewed the virtual office and said two job titles are wrong. Nobody has the job "Sales Enablement": that person is the Sales Manager, who takes the plan from Commercial and applies it with customers. Nobody has the job "Partnerships": that person is the Business Development Manager, who does the same for partners and new business.

**Goals:** one person per title; the two specialists are gone from the office, the team, new runs and new reports; their work is still delivered.
**Non-goals:** changing Marketing, the other Sales specialists or the content calendar; new deliverables.
**Anti-goals:** losing the scripts or the partner plan; breaking finished reports, saved teams or a run in progress.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| Rename | The specialists take the managers' titles and the leads become heads | Two levels of manager; not what the client described |
| A | One person on screen, the specialist's step kept behind the scenes | Smallest change, but the extra agent still exists |
| **B (chosen by the owner)** | The specialists are removed and the managers do their work | Changes how a run works; the manager plans, does its own work and combines the team's in fewer steps |

## What the user sees

- **Office:** Sales has the Sales Manager, B2B Sales, CRM & Automation and the Sales Planner. Business Development has the Business Development Manager alone. Desks nobody owns are removed.
- **Team screen:** the two specialists are gone. Each manager's card says what they do. Managers still join by themselves when the work needs them, on every project.
  - Sales Manager: "Takes the commercial plan and applies it with customers: scripts, objection replies and training."
  - Business Development Manager: "Takes the commercial plan and applies it with customers: partners, resellers and referral deals."
- **Business development has no specialists to tick**, so its group shows only the manager.
- **New reports:** one section per manager, holding the scripts or the partner plan.
- **Old reports and runs:** the two old sections stay, under the new titles with what they hold: "Sales Manager: scripts and training" and "Business Development Manager: partners".
- The "Sales enablement kit" keeps its name. It is a document, not a job.
- Everything in English and Arabic.

## How a run works

1. The Commercial Director gives each department its direction, as today.
2. Each manager plans, as today. The Business Development Manager has nobody to brief, so its plan holds only the objective, gaps and questions. A plan with no steps is valid only for a department with no specialists.
3. The specialists work.
4. The Commercial Consultant sets out prices, margins and budget, as today.
5. The Sales and Business Development Managers write their parts. They now receive the Consultant's work, so the scripts and partner offers use the agreed prices and margins. Each checks its specialists' work and adds its own: scripts, objection replies and training, or partner types, offers and first steps.
6. The Commercial Director signs off, then the quality check. With one department, that manager writes the final report, as today.

The managers' parts must carry figures and something to draw, like a specialist's work does today. The final report may take missing figures and charts from them.

## Deliverables

A deliverable now names the managers it needs as well as its specialists.

| Deliverable | Managers | Core specialists | Join when on the team |
|---|---|---|---|
| Sales enablement kit | Sales | none | B2B Sales, Creative |
| Business development plan | Business development | Commercial Consultant | B2B Sales, Sales Planner |
| Go-to-market | chosen by the Director, who is always offered Business development | Strategy, Consultant, Sales Planner | Paid Media, Content & Social |

The others keep their specialists, whose managers join as today. A custom brief is offered all three managers. A deliverable with a named manager and no core specialists is not treated as a custom brief.

**Effect on teams:** any team can now make the sales enablement kit and the business development plan, because managers are not chosen.

## Data

- A new migration; applied migrations are not edited.
- The two agents are switched off and not deleted, because old runs and prompt history point to them.
- They are removed from the deliverables and from saved teams. A team left with only the Consultant stays valid, so the smallest saved team becomes one.
- `sales_brief`, `sales_combine`, `bizdev_brief` and `bizdev_combine` get new prompt versions that carry over the two specialists' craft rules, including: never invent a customer, a result or a partner. The Sales Planner's prompt stops mentioning Sales Enablement. Earlier versions stay in the history.
- A run already planned with the old agents finishes the old way.

## Risks

- **Quality:** one step now does what two did. Compare a sales kit, a business development plan and a go-to-market plan from the real model before and after release.
- **Length:** the managers' writing steps may need a higher output limit. Decided from that comparison.

## Tests

- Unit: a department with no specialists; the Consultant's work reaching both managers; Business development alone and with others; the kit not treated as a custom brief; an old plan finishing; office people and desks; old section titles.
- Database: agents off, deliverables, cleaned teams, starting both deliverables with a small team.
- E2E: the team screen, and a run that includes Business development.
- All suites run in GitHub Actions.

## Left to the builder

File layout, the column that holds a deliverable's managers, and the exact prompt wording within the rules above.
