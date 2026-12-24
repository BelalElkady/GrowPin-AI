# The brand kit as a step of the project setup

Status: approved by the owner on 24 Dec 2026.

**Why:** a report cannot be shared, nor posts sent for approval, without a brand kit, and the setup never says so. Every project should be ready to share when its setup ends.

**Goals:** a Brand kit step just before Review; each project may have its own kit.
**Non-goals:** the AI team reading the kit.
**Anti-goals:** a change in one project showing on another; anything already sent changing by itself.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen by the owner)** | A kit per project, starting from the agency's | Everything a client sees must use the project's kit |
| B | The step edits the one agency kit | Smaller, but a change in one project shows on every client's links, and strategists could only look |

## What the user sees

- Basics, Business, Goals, Sources, Accounts, Team, **Brand kit**, Review.
- The step has the form and live preview of the brand kit page, filled in from the project's kit, or the agency's, or the agency's name and default colours.
- Whoever may edit the project may edit its kit. The agency page stays for owners and admins and is the default.
- Continue without a change saves nothing when a kit already exists, so the project keeps following the agency's. With no kit anywhere, Continue saves one for the project.
- Review names the kit with its name and colours and an Edit link. The setup cannot be finished without a kit (the project's or the agency's).
- After the setup, the kit is a section of the project's "Profile and sources" tab. Those who may only read see the preview.
- "Use the agency's kit" (added at the owner's request, 24 Dec 2026) deletes the project's kit after a confirmation. It shows, in the setup and on the project, only when the project has its own kit and the agency has one.
- "Save your brand kit first", when sharing or sending posts, leads to the project's kit, which a strategist can save too.
- English and Arabic.

## Rules

- The project's kit wins; without one, the agency's is used. This holds for shared reports, PDFs, slides, approval pages and the approval message. It is read when the page is opened, as today, so links already sent follow later changes to the project's kit.
- Existing projects have no kit of their own and keep the agency's.
- A project halfway through its setup keeps its place. One that had reached Review lands on Brand kit.
- A project's logo is its own file, copied when it starts from the agency's: replacing the agency's logo deletes the old file.
- Deleting a project deletes its kit, and the worker then removes its logos.

## Tests

- Database: who may save and read, fallback, each function that uses a kit, steps, finishing, logo folders, sweeping.
- Unit: the steps, the fallback, saving with a copied logo.
- E2E: the setup in both languages; a project's kit on a shared page while another project keeps the agency's.
- All suites run in GitHub Actions.

## Left to the builder

File layout, table and function names, and the wording of the new texts.
