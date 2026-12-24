# Virtual office implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Executed in the main session, as the owner asked.

**Goal:** show a run as people at work in a 3D office, and as people on a break when nothing runs.
**Architecture:** `office.ts` (plain) turns a run into people, moods and handovers. `floor.ts` (plain) holds desks, break spots and routes. `stage.ts` (three.js) draws what they say and decides nothing. React owns all text.
**Tech stack:** three 0.188, Next 16.4, next-intl, vitest, Playwright.
**Spec:** `docs/superpowers/specs/2026-12-24-virtual-office-design.md`

## Global constraints

- Nothing 3D is requested before the office is opened; at most 4 MB on the first opening.
- No migration, no AI call, no change to the security headers.
- Same keys in `en.json` and `ar.json`; logical CSS only; the room is not mirrored in Arabic.
- Reduced motion or no WebGL: diagram only.

## Review focus

1. A step fails or a run is cancelled half way: nobody is shown waiting for work that will not come.
2. A re-run turns finished steps back to not started: people return to their desks and hand over again.
3. The tab is hidden for minutes: on return the scene is the true state, with no backlog of walks.
4. An agent the office has no desk for (added by an admin): still appears.
5. A run from before managers, or a calendar: the right people, no Director.

### Task 1: models

Files: `scripts/office-models.mjs`, `public/office/*.glb`, `public/office/LICENSES.md`, `Dockerfile`, `package.json`.
- [x] Each body: weapons removed, one mesh, material number per vertex, simplified, only the clips `Idle, Walk, Wave, Sit, Type, Coffee, Talk, Carry`.
- [x] One `furniture.glb` with vertex colours. Total of `public/office` under 3 MB.
- [x] The Docker image copies `public/`; `deploy-config.test.ts` checks it.

### Task 2: state (`src/lib/runs/office.ts`, `tests/unit/office.test.ts`)

Produces:
- `type Mood = "break"|"ready"|"briefed"|"working"|"done"|"failed"|"stopped"|"asking"`, `type Place = "desk"|"break"|"front"`
- `type Person = { id: string; mood: Mood; place: Place; node: string | null }`
- `type Handover = { key: string; who: string; to: string; fetch: boolean }` (`to` is a person or `"board"`)
- `type Office = { people: Person[]; handovers: Handover[]; report: boolean; active: boolean }`
- `fullTeam(team: string[] | null): string[]`, `officeOf(run: OfficeRun | null, team: string[] | null): Office`, `walksBetween(prev: Office, next: Office): Handover[]`, `startsFromBreak(o: Office): boolean`
- [x] Tests first: every status; two managers, one manager, calendar, older run; revision; waiting; failure; cancelled; re-run; no run.

### Task 3: floor (`src/lib/runs/floor.ts`, `tests/unit/floor.test.ts`)

Produces `seatOf(people)`, `BREAK_SPOTS`, `route(from, to)`, `WALLS`.
- [x] Tests first: 18 people get 18 different desks and break spots, an unknown agent gets one too, and no route between any two places crosses a wall.

### Task 4: stage and view

Files: `src/components/office/{cast,stage}.ts`, `office-view.tsx`, `office-switch.tsx`; `run-flow.tsx` split into `run-flow.tsx` and `step-details.tsx`; `run-detail.tsx`; project page; `queries.ts` (`team`, `startedAt`, `finishedAt`, `getActiveRun`); messages.
- [x] Browser tests (`e2e/office.spec.ts`), en and ar: no `/office/` request before opening; choice remembered; a click shows the right details; waiting leads to the questions; break on the project page, back to work after a run starts; reduced motion keeps the diagram.
- [x] By eye: desktop, phone, light, dark. Measure download and frame rate.
- [x] README rule 38, all suites, commit.

### Task 5: replay

Produces `replayOf(run): Replay | null` with `length` and `at(seconds): OfficeRun`; controls in `office-view.tsx`.
- [x] Tests first: about 45 s, gaps cut to 1 s, repeats, missing times, end state equals the live state.
- [x] Browser test: replay reaches the end. All suites, commit.
