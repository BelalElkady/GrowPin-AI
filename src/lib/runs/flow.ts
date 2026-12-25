// The run as a flow of boxes and arrows (like a build pipeline): the Commercial Director's direction,
// the managers' briefs, the specialists, each department's report, the final report and the QA review.
// A run from before managers, and a calendar, has one plan instead: the plan, the
// specialists in the order the plan needs them, the consolidation and the QA review, then a
// revision when QA asked for one. A calendar for Instagram or Facebook has an account check between the plan
// and the specialists; a plan with Marketing has one for each connected account before Marketing's brief. Pure layout, so it is tested without a browser.

import { CHECK_PLATFORMS, CHECK_STEP, isCheckStep, planCheckKey } from "./checks";
import { CONSULTANT } from "./departments";

export type FlowStep = { stepKey: string; status: string };
// `review` is false for a run started with the quality check switched off.
// `managers` and each step's `by` (its department) are there when the run has managers. `handsOn` are those
// who add work of their own, from the consultant's; a run from before that has none.
export type FlowPlan = { steps?: { agent: string; depends_on: string[]; by?: string }[]; review?: boolean; managers?: string[]; handsOn?: string[] } | null;

export type FlowNodeKind = "plan" | "check" | "brief" | "spec" | "combine" | "calendar" | "consolidate" | "qa";
export type FlowNode = {
  key: string;
  kind: FlowNodeKind;
  agent?: string;
  /** The step's own status, or "pending" when the step has not been created yet. */
  status: string;
  col: number;
  row: number;
  x: number;
  y: number;
};
export type FlowEdge = { from: string; to: string; path: string };
export type Flow = { nodes: FlowNode[]; edges: FlowEdge[]; width: number; height: number };

export const NODE_W = 220;
export const NODE_H = 64;
const COL_GAP = 62;
const ROW_GAP = 14;
const PAD = 12;

// Layer of each agent: 0 when it needs nothing, otherwise one more than its deepest dependency.
function depthOf(steps: { agent: string; depends_on: string[] }[]): Map<string, number> {
  const depth = new Map<string, number>();
  const byAgent = new Map(steps.map((s) => [s.agent, s]));
  const visit = (a: string, seen: Set<string>): number => {
    const known = depth.get(a);
    if (known !== undefined) return known;
    if (seen.has(a)) return 0; // a cycle never gets this far (the plan is validated), but never loop
    seen.add(a);
    const deps = (byAgent.get(a)?.depends_on ?? []).filter((d) => byAgent.has(d));
    const d = deps.length ? 1 + Math.max(...deps.map((x) => visit(x, seen))) : 0;
    depth.set(a, d);
    return d;
  };
  for (const s of steps) visit(s.agent, new Set());
  return depth;
}

// A content calendar's writing batches (cal:1, cal:2, ...) are one box.
export function batchStatus(steps: FlowStep[]): string | null {
  const all = steps.filter((s) => s.stepKey.startsWith("cal:")).map((s) => s.status);
  if (!all.length) return null;
  return ["failed", "incomplete", "running", "blocked", "cancelled", "queued"].find((x) => all.includes(x)) ?? "completed";
}

export function buildFlow(plan: FlowPlan, steps: FlowStep[], o: { rtl?: boolean } = {}): Flow {
  const status = new Map(steps.map((s) => [s.stepKey, s.status]));
  const writing = batchStatus(steps);
  if (writing) status.set("calendar", writing);
  const st = (key: string) => status.get(key) ?? "pending";
  const specs = plan?.steps ?? [];
  const depth = depthOf(specs);
  // Only when the step exists: a calendar for another channel has none, nor a plan with nothing connected.
  const checks: string[] = [CHECK_STEP, ...CHECK_PLATFORMS.map(planCheckKey)].filter((k) => status.has(k));
  // Until the briefs are one plan, the managers are the ones already briefing.
  const managers = plan?.managers ?? steps.flatMap((s) => (s.stepKey.startsWith("brief:") ? [s.stepKey.slice("brief:".length)] : []));
  // A manager may have nobody to brief, so a plan with managers and no specialists is a plan too.
  const planned = specs.length > 0 || !!plan?.managers?.length;
  const combining = managers.length > 1 && planned;
  const handsOn = (plan?.handsOn ?? []).filter((m) => managers.includes(m));
  const consulted = specs.some((s) => s.agent === CONSULTANT);
  const shift = (checks.length ? 1 : 0) + (managers.length ? 1 : 0);
  const layerCount = specs.length ? Math.max(...specs.map((s) => depth.get(s.agent) ?? 0)) + 1 : 0;

  type Draft = Omit<FlowNode, "x" | "y">;
  const drafts: Draft[] = [{ key: "plan", kind: "plan", status: st("plan"), col: 0, row: 0 }];
  const rows = new Map<number, number>();
  const nextRow = (col: number) => {
    const r = rows.get(col) ?? 0;
    rows.set(col, r + 1);
    return r;
  };
  rows.set(0, 1);
  for (const key of checks) drafts.push({ key, kind: "check", status: st(key), col: 1, row: nextRow(1) });
  const briefing = checks.length ? 2 : 1;
  for (const m of managers) drafts.push({ key: `brief:${m}`, kind: "brief", status: st(`brief:${m}`), col: briefing, row: nextRow(briefing) });
  for (const s of specs) {
    const col = 1 + shift + (depth.get(s.agent) ?? 0);
    drafts.push({ key: `spec:${s.agent}`, kind: "spec", agent: s.agent, status: st(`spec:${s.agent}`), col, row: nextRow(col) });
  }
  // After the specialists: consolidation and QA, once the plan exists (before it, only the plan box).
  let col = 1 + shift + layerCount;
  if (combining) {
    // The departments' reports stand beside the consultant, who also works after every specialist, or
    // after the consultant when a manager's own work needs it.
    const last = Math.max(-1, ...specs.filter((s) => handsOn.length > 0 || s.agent !== CONSULTANT).map((s) => depth.get(s.agent) ?? 0));
    const at = 1 + shift + last + 1;
    for (const m of managers) drafts.push({ key: `combine:${m}`, kind: "combine", status: st(`combine:${m}`), col: at, row: nextRow(at) });
    col = Math.max(col, at + 1);
  }
  const chain: [string, FlowNodeKind][] = [["consolidate", "consolidate"]];
  if (plan?.review !== false) chain.push(["qa", "qa"]);
  if (writing) chain.unshift(["calendar", "calendar"]);
  // Where the last specialists hand their work on.
  const first = chain[0][0];
  if (status.has("consolidate_r1") || status.has("qa_r1")) chain.push(["consolidate_r1", "consolidate"], ["qa_r1", "qa"]);
  if (planned || status.has("consolidate") || status.has("qa"))
    for (const [key, kind] of chain) drafts.push({ key, kind, status: st(key), col: col++, row: 0 });

  const cols = Math.max(...drafts.map((d) => d.col)) + 1;
  const height = Math.max(...[...new Set(drafts.map((d) => d.col))].map((c) => drafts.filter((d) => d.col === c).length));
  const innerH = height * NODE_H + (height - 1) * ROW_GAP;
  const width = PAD * 2 + cols * NODE_W + (cols - 1) * COL_GAP;
  const totalH = PAD * 2 + innerH;
  const colCount = (c: number) => drafts.filter((d) => d.col === c).length;

  const nodes: FlowNode[] = drafts.map((d) => {
    const inCol = colCount(d.col);
    const colH = inCol * NODE_H + (inCol - 1) * ROW_GAP;
    const xLtr = PAD + d.col * (NODE_W + COL_GAP);
    return { ...d, x: o.rtl ? width - xLtr - NODE_W : xLtr, y: PAD + (innerH - colH) / 2 + d.row * (NODE_H + ROW_GAP) };
  });
  const at = new Map(nodes.map((n) => [n.key, n]));

  const pairs: [string, string][] = [];
  // A calendar's specialists with nothing to wait for start from its check when there is one. A plan's checks
  // are Marketing's: the other managers are briefed straight from the direction.
  const root = managers.length ? "plan" : (checks[0] ?? "plan");
  for (const key of checks) pairs.push(["plan", key]);
  for (const m of managers) for (const from of m === "marketing" && checks.length ? checks : ["plan"]) pairs.push([from, `brief:${m}`]);
  // The consultant waits for everyone; an arrow from those nobody else waits for says the same.
  const working = specs.filter((s) => s.agent !== CONSULTANT || !managers.length);
  const waitedFor = (agent: string, by?: string) => working.some((s) => s.depends_on.includes(agent) && (by === undefined || s.by === by));
  for (const s of specs) {
    const key = `spec:${s.agent}`;
    const consults = managers.length > 0 && s.agent === CONSULTANT;
    const deps = s.depends_on.filter((d) => specs.some((x) => x.agent === d) && !(consults && waitedFor(d)));
    for (const d of deps) pairs.push([`spec:${d}`, key]);
    const briefed = !!s.by && managers.includes(s.by);
    // Its own manager's brief, unless a colleague's work already leads here from it.
    if (briefed && !deps.some((d) => specs.some((x) => x.agent === d && x.by === s.by))) pairs.push([`brief:${s.by}`, key]);
    else if (!deps.length) pairs.push([root, key]);
    // Delivered to the managers who use it, or straight to the final report.
    if (consults) {
      if (!combining || !handsOn.length) pairs.push([key, first]);
    } else if (combining) {
      if (!waitedFor(s.agent, s.by)) pairs.push([key, s.by && managers.includes(s.by) ? `combine:${s.by}` : first]);
    } else if (!specs.some((x) => x.depends_on.includes(s.agent))) pairs.push([key, first]);
  }
  for (const m of managers) {
    const report = combining ? `combine:${m}` : first;
    if (combining && consulted && handsOn.includes(m)) pairs.push([`spec:${CONSULTANT}`, report]);
    // Nobody to brief: the manager goes from its plan to its report.
    if (planned && !specs.some((s) => s.by === m)) pairs.push([`brief:${m}`, report]);
    if (combining) pairs.push([report, first]);
  }
  if (!specs.length && !managers.length && at.has(first)) pairs.push([root, first]);
  for (let i = 0; i + 1 < chain.length; i++) if (at.has(chain[i][0]) && at.has(chain[i + 1][0])) pairs.push([chain[i][0], chain[i + 1][0]]);

  const edges: FlowEdge[] = [];
  for (const [from, to] of pairs) {
    const a = at.get(from);
    const b = at.get(to);
    if (!a || !b) continue;
    // Out of the source's far side, into the target's near side (mirrored for right-to-left).
    const dir = o.rtl ? -1 : 1;
    const x1 = a.x + (o.rtl ? 0 : NODE_W);
    const x2 = b.x + (o.rtl ? NODE_W : 0);
    const y1 = a.y + NODE_H / 2;
    const y2 = b.y + NODE_H / 2;
    const k = Math.max(24, Math.abs(x2 - x1) / 2) * dir;
    edges.push({ from, to, path: `M ${x1} ${y1} C ${x1 + k} ${y1}, ${x2 - k} ${y2}, ${x2} ${y2}` });
  }
  return { nodes, edges, width, height: totalH };
}

// The box to show details for when nothing was chosen: what needs attention first (a failed or
// running step), otherwise the last finished one.
export function defaultNode(nodes: FlowNode[]): string | null {
  const pick = (f: (n: FlowNode) => boolean) => nodes.find(f)?.key;
  return (
    pick((n) => n.status === "failed" || n.status === "incomplete") ??
    pick((n) => n.status === "running") ??
    [...nodes].reverse().find((n) => n.status === "completed")?.key ??
    nodes[0]?.key ??
    null
  );
}

// Every box that comes before `key`, following the arrows back.
export function ancestorsOf(key: string, edges: FlowEdge[]): string[] {
  const seen = new Set<string>();
  const stack = [key];
  while (stack.length) {
    const k = stack.pop()!;
    for (const e of edges) if (e.to === k && !seen.has(e.from)) {
      seen.add(e.from);
      stack.push(e.from);
    }
  }
  return [...seen];
}

// The earlier boxes that have not finished successfully. A re-run from `key` is only allowed when
// this is empty (the database applies the same rule). An account check never holds a re-run back: the
// work goes on without it.
export function unfinishedBefore(key: string, flow: Flow): string[] {
  const status = new Map(flow.nodes.map((n) => [n.key, n.status]));
  return ancestorsOf(key, flow.edges).filter((k) => !isCheckStep(k) && status.get(k) !== "completed");
}

// The database cannot re-run from an account check (rerun_run_from rejects it): a re-run from the plan
// checks again, and one from anywhere later keeps the checks it has.
export function canRerunFrom(key: string): boolean {
  return !isCheckStep(key);
}
