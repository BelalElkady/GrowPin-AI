// What a running workflow is doing right now, worked out from its plan and its steps. Used by the
// "running now" card, so a person sees progress without opening the run.

import { isCheckStep } from "./checks";

export type LiveStep = { stepKey: string; status: string };
export type LivePlan = { steps?: { agent: string }[]; review?: boolean; managers?: string[] } | null;
export type LivePhase =
  | { kind: "planning" }
  | { kind: "briefing"; manager: string }
  | { kind: "checking" }
  | { kind: "agent"; agent: string }
  | { kind: "writing" }
  | { kind: "combining"; manager: string }
  | { kind: "consolidating" }
  | { kind: "review" }
  | { kind: "idle" };

export type LiveSummary = { done: number; total: number | null; phase: LivePhase };

// The job is the plan, the account checks (a calendar for Instagram or Facebook has one, a plan one
// for each connected account), each specialist, the
// consolidation and the review; with managers also each brief and, from two managers on, each department's
// report. Until it is planned the total is not known. A revision round
// adds steps, but progress never passes the total.
export function summarizeRun(plan: LivePlan, steps: LiveStep[]): LiveSummary {
  // A content calendar's writing batches count as one step, finished once the consolidation starts.
  const batches = steps.filter((s) => s.stepKey.startsWith("cal:"));
  const rest = steps.filter((s) => !s.stepKey.startsWith("cal:"));
  // The consolidation, and the quality check unless it was switched off.
  const closing = plan?.review === false ? 1 : 2;
  const checked = rest.filter((s) => isCheckStep(s.stepKey)).length;
  const count = plan?.managers?.length ?? 0;
  const managing = count + (count > 1 ? count : 0);
  const total = plan?.steps ? 1 + managing + checked + plan.steps.length + (batches.length ? 1 : 0) + closing : null;
  const written = batches.length && rest.some((s) => s.stepKey.startsWith("consolidate")) ? 1 : 0;
  const completed = rest.filter((s) => s.status === "completed").length + written;
  const done = total == null ? completed : Math.min(completed, total);
  const running = steps.find((s) => s.status === "running");
  let phase: LivePhase;
  if (running) {
    if (isCheckStep(running.stepKey)) phase = { kind: "checking" };
    else if (running.stepKey.startsWith("spec:")) phase = { kind: "agent", agent: running.stepKey.slice("spec:".length) };
    else if (running.stepKey.startsWith("brief:")) phase = { kind: "briefing", manager: running.stepKey.slice("brief:".length) };
    else if (running.stepKey.startsWith("combine:")) phase = { kind: "combining", manager: running.stepKey.slice("combine:".length) };
    else if (running.stepKey.startsWith("cal:")) phase = { kind: "writing" };
    else if (running.stepKey.startsWith("consolidate")) phase = { kind: "consolidating" };
    else if (running.stepKey.startsWith("qa")) phase = { kind: "review" };
    else phase = { kind: "planning" };
  } else {
    phase = total == null ? { kind: "planning" } : { kind: "idle" };
  }
  return { done, total, phase };
}
