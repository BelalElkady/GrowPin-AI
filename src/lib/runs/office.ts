// The run as people in an office: who works, who waits, who is on a break and who carries what to whom.
// Worked out from the run's saved steps and nothing else, so the office can never show work that is
// not happening. No 3D here: src/components/office draws it.

import { CONSULTANT, DEPARTMENTS, DIRECTOR_KEY, finalAuthor, isHandsOn, isManager, managerKey, MANAGERS, RETIRED } from "./departments";
import { buildFlow, type FlowNode, type FlowPlan, type FlowStep } from "./flow";
import { stepName } from "./step-name";

export const QUALITY_KEY = "quality_reviewer";
const PLANNER = "content_social";

export type OfficeRun = { flow: number; status: string; plan: FlowPlan; steps: FlowStep[]; hasReport: boolean };

export type Mood = "break" | "ready" | "briefed" | "working" | "done" | "failed" | "stopped" | "asking";
export type Place = "desk" | "break" | "front";
/** `node` is the box of the diagram whose details this person opens; null when not part of the run. */
export type Person = { id: string; mood: Mood; place: Place; node: string | null };
/** Work passed on: `who` walks to `to` with it, or to get it (`fetch`). */
export type Handover = { key: string; who: string; to: string | "board"; fetch: boolean };
export type Office = { people: Person[]; handovers: Handover[]; report: boolean; active: boolean };

const ACTIVE = ["queued", "running", "waiting_for_input"];

// Everyone who works on a project: its specialists, the managers they answer to, the managers who do
// work of their own, the Director, the consultant and the quality check. Null is the full team.
export function fullTeam(team: readonly string[] | null): string[] {
  const has = (a: string) => !team || team.includes(a);
  return [
    DIRECTOR_KEY,
    CONSULTANT,
    ...MANAGERS.flatMap((m) => {
      const people = (DEPARTMENTS[m] as readonly string[]).filter(has);
      return people.length || isHandsOn(m) ? [managerKey(m), ...people] : [];
    }),
    QUALITY_KEY,
  ];
}

// Who does the work of a box. A plan's accounts are read by the content specialist, or by the Marketing
// Manager when the project has none.
function ownerOf(node: FlowNode, run: OfficeRun, everyone: string[]): string {
  if (node.kind === "qa") return QUALITY_KEY;
  if (node.kind === "check" && run.flow === 2 && !everyone.includes(PLANNER)) return managerKey("marketing");
  if (node.kind === "check" || node.kind === "calendar") return PLANNER;
  const who = stepName(node.key, { flow: run.flow, managers: run.plan?.managers }).who ?? PLANNER;
  // An older run's agent whose work is now its manager's.
  return RETIRED[who] ? managerKey(RETIRED[who]) : who;
}

function moodOf(nodes: FlowNode[], active: boolean, planned: boolean): { mood: Mood; node: string } {
  const find = (...s: string[]) => nodes.find((n) => s.includes(n.status))?.key;
  const running = find("running");
  if (running) return { mood: "working", node: running };
  const failed = find("failed", "incomplete");
  if (failed) return { mood: "failed", node: failed };
  const queued = find("queued");
  const done = [...nodes].reverse().find((n) => n.status === "completed")?.key;
  const pending = find("pending");
  // A run that has stopped gives nobody more work.
  if (active && queued) return { mood: "briefed", node: queued };
  // Until the plan exists nobody knows whose work is finished, so nobody leaves yet.
  if (active && (pending || (done && !planned))) return { mood: "ready", node: done ?? pending! };
  const stopped = find("skipped", "blocked", "cancelled", "queued", "pending");
  if (stopped) return { mood: "stopped", node: stopped };
  return { mood: "done", node: done ?? nodes[0].key };
}

const placeOf = (mood: Mood): Place => (mood === "asking" ? "front" : ["ready", "briefed", "working", "failed"].includes(mood) ? "desk" : "break");

export function officeOf(run: OfficeRun | null, team: readonly string[] | null): Office {
  const everyone = fullTeam(team);
  if (!run) return { people: everyone.map((id) => ({ id, mood: "break", place: "break", node: null })), handovers: [], report: false, active: false };

  const flow = buildFlow(run.plan, run.steps);
  const active = ACTIVE.includes(run.status);
  const owner = new Map(flow.nodes.map((n) => [n.key, ownerOf(n, run, everyone)]));
  const work = new Map<string, FlowNode[]>();
  for (const n of flow.nodes) work.set(owner.get(n.key)!, [...(work.get(owner.get(n.key)!) ?? []), n]);

  // While the run waits for the user, one person asks and nobody else has anything to do.
  const waiting = run.status === "waiting_for_input";
  const managers = run.plan?.managers ?? run.steps.flatMap((s) => (s.stepKey.startsWith("brief:") ? [s.stepKey.slice(6)] : []));
  const asker = !waiting ? null : run.flow !== 2 ? finalAuthor(undefined) : managers.length === 1 && isManager(managers[0]) ? managerKey(managers[0]) : DIRECTOR_KEY;

  const ids = [...everyone, ...[...work.keys()].filter((id) => !everyone.includes(id))];
  if (asker && !ids.includes(asker)) ids.push(asker);
  const people = ids.map((id): Person => {
    const nodes = work.get(id);
    if (id === asker) return { id, mood: "asking", place: "front", node: nodes?.[0].key ?? "plan" };
    if (!nodes) return { id, mood: "break", place: "break", node: null };
    const { mood, node } = moodOf(nodes, active, !!run.plan?.steps?.length || !!run.plan?.managers?.length);
    return { id, mood, place: waiting && mood !== "failed" ? "break" : placeOf(mood), node };
  });

  const handovers: Handover[] = [];
  const passed = new Set<string>();
  for (const e of flow.edges) {
    const from = flow.nodes.find((n) => n.key === e.from)!;
    if (from.status !== "completed") continue;
    const a = owner.get(e.from)!;
    const b = owner.get(e.to)!;
    if (a === b) continue;
    // A brief is collected by each person it is for; finished work is delivered once.
    const fetch = from.kind === "plan" || from.kind === "brief";
    if (!fetch && passed.has(e.from)) continue;
    passed.add(e.from);
    handovers.push({ key: `${e.from}>${e.to}`, who: fetch ? b : a, to: fetch ? a : b, fetch });
  }
  const report = run.hasReport && !active;
  if (report) handovers.push({ key: "report", who: owner.get("consolidate") ?? finalAuthor(run.plan?.managers), to: "board", fetch: false });
  return { people, handovers, report, active };
}

// What was passed on between two states of the same office.
export function walksBetween(prev: Office, next: Office): Handover[] {
  const known = new Set(prev.handovers.map((h) => h.key));
  return next.handovers.filter((h) => !known.has(h.key));
}

// A run in which nothing is finished yet: whoever has work is just coming back from the break.
export function startsFromBreak(o: Office): boolean {
  return o.active && o.handovers.length === 0 && o.people.every((p) => p.mood !== "done");
}
