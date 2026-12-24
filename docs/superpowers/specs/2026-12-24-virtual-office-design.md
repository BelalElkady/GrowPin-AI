# Part 3: the virtual office

Status: approved by the owner on 24 Dec 2026, and the team picture accepted the same day. The owner then added breaks: people with nothing to do go to the kitchen or outside until a deliverable is run. Built the same day (live office and replay); measured: 0.65 MB of models, 60 frames per second on a desktop with a graphics card. Still to check on an ordinary laptop and a real phone. Parent spec: `2026-12-23-projects-team-office-design.md`.

**Why:** the owner wants an agency to feel it has hired a commercial team. Today a run is a diagram of boxes that change colour. The office shows the same work as people in rooms.

**Goals:** see at a glance who is working, who waits for whom and who needs you; watch a finished run again; nothing on screen that did not happen.
**Non-goals:** new agents or AI calls; changing how a run works; a game, chat with the characters, sound, or decorating the office.
**Anti-goals:** showing work that is not happening; slowing the run page for people who never open the office; losing the diagram.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| A | Figures made of simple shapes in code | Smallest download, least lifelike |
| **B (chosen by the owner)** | Ready-made 3D characters and furniture | Closest to a real office; a larger download when opened, and the look is limited to what the packs hold |
| C | Characters made for GrowPin by an artist | Unique, but costs money and time. Can replace B's files later without rebuilding the office |

## What the user sees

- The run page keeps the diagram and gains an **Open the office** button. The choice is remembered on that device. The office takes the diagram's place, with a button back.
- The project page has the same office. With no deliverable running, the whole team is on a break. While one runs, it shows that run and links to it.
- One floor seen from above at an angle: a room each for Marketing, Sales and Business Development, a front area for the Commercial Director, the Consultant and the quality check, a report board, a kitchen and a garden. Drag to turn, scroll or pinch to zoom, one button to reset the view.
- **Desks are for work, the kitchen and the garden are for breaks.** The project's whole team is in the office. Whoever has nothing to do has a coffee or a chat, and now and then moves between the two. When a deliverable is run they walk back to their desks as the plan gives them work.
- Each role always has the same character, and is called by its role ("SEO"), never by an invented person's name.
- Clicking a person opens the same details as clicking a box: task, status, cost, output, re-run.
- A line of text says what is happening now ("Paid Media and SEO are working"). It is ordinary text, so screen readers get it.

## What each movement means

The scene is worked out from the run's saved steps and nothing else.

| Saved state | In the office |
|---|---|
| No run, not part of this run, or finished with everything | On a break in the kitchen or the garden, with a tick if they finished work in this run |
| Has a step that is not created yet | Sits at the desk, idle |
| Queued | Has the brief on the desk, idle |
| Running | Types at the desk, with a progress ring that has no percentage (none is known) |
| Completed | Carries a page to whoever uses it next, then sits, or takes a break when nothing is left to do |
| Failed or incomplete | Stops, with a warning above the desk |
| Skipped, blocked or cancelled | On a break, with a grey mark |
| Run waiting for input | The Commercial Director, or the only manager, stands with a hand up, and the others take a break. Clicking goes to the questions |
| Run finished | The report goes up on the board. Clicking opens the report |

- Briefs: a specialist walks to the manager who briefed it, then back to its desk.
- A quality check that asks for a revision sends the page back to its writer.
- A calendar, and a run from before managers, uses the same people the diagram names. Writing batches happen at one desk.
- The page learns of changes every 5 seconds, as today. Walks are short and play in order. If the scene falls more than 5 seconds behind, it jumps to the true state.

## Replay

- A finished run has a **Replay** button: play, pause, a time bar and 1x, 2x and 4x speed. A "Replay" label stays on screen throughout.
- It uses each step's saved start and end times. A whole run plays in about 45 seconds, in proportion, and any gap in which nobody worked is cut to 1 second.
- A step that ran more than once is shown at its last attempt, because that is all that is saved. The details still give the number of attempts.

## Phones, weak devices and accessibility

- The diagram comes first everywhere. Phones can open the office too, with simpler shadows and fewer frames per second.
- The diagram is the only view when the device asks for reduced motion or cannot draw 3D. If the office runs slowly, it lowers its quality, then suggests the diagram.
- Drawing stops when the office is off screen or the tab is hidden.
- The 3D picture is hidden from screen readers. The text line, a list of people with their states, and the details are ordinary page elements that work by keyboard.
- Arabic: names and controls are page text, read right to left. The room itself is not mirrored.

## Models

- **Characters:** Quaternius' Ultimate Modular Men and Women (11 and 10 characters, 24 animations each). Its Universal Animation Library is the second source of movements. All are CC0: commercial use, no credit required.
- **Furniture:** Kenney's Furniture Kit, listed as CC0.
- **Checked:** both packs are CC0 and include office clothes, walking, waving and standing. There is no sitting or typing, so sitting, typing, carrying, talking and drinking coffee are posed in code when the files are made (`scripts/office-models.mjs`).
- Files are served from our own site (`public/office/`), with the licence of each pack beside them. Nothing is loaded from another company while the page is open.

## How it is built

- `three`, loaded only when the office is opened. `@react-three/fiber` was planned and then dropped: people walking and queuing errands are easier to drive directly, and it would have held React below 19.4.
- `src/lib/runs/office.ts`: plain functions with no 3D, tested alone. One turns a run into the state of every person; one lists the walks between two states; one turns saved times into a replay.
- `src/components/office/`: draws that state and decides nothing. The details panel is taken out of `run-flow.tsx` and shared by both views.
- `StepView` gains the start and end times already in the database. **No migration, no new agent, no AI cost.**
- Security headers stay as they are if possible. Models are therefore exported without the compression that needs extra script permissions, and with plain colours in place of picture textures. Any change to the headers is reported to the owner.
- The Docker image must copy `public/`, which the project does not have today.

## Limits to meet

- Nothing 3D is downloaded until the office is opened.
- At most 4 MB downloaded on the first opening; cached after that.
- About 60 frames per second on an ordinary laptop and 30 on a mid-range phone, with 18 people in the room.

## Tests

- Unit: every step status; each flow (two managers, one manager, calendar, older run); revision, failure, waiting, re-run; catching up; replay times with gaps, repeats and missing times.
- Browser, English and Arabic: opens and closes, choice remembered, a click shows the right details, waiting leads to the questions, replay reaches the end, reduced motion keeps the diagram, no 3D file requested before opening.
- By eye: desktop and phone, light and dark, a real run while it works.

## Order of work

1. **Models:** check the packs, choose the team, picture to the owner.
2. **Live office:** rooms, people, states, details, fallbacks.
3. **Replay.**

Steps 2 and 3 are each committed when their tests pass, and pushed only when the owner says so.

## Calls made for the owner (change any of these)

- The diagram is shown first and the office is one click away.
- People who are not needed in a run are on a break, never at a desk. They can be clicked, and the details say they are not part of this deliverable.
- Roles have no personal names.
- No sound.
- The office belongs to a project and its runs. One office for a whole agency can come later.
