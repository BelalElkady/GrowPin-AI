// What a running workflow is doing right now, worked out from its plan and its steps. Used by the
// "running now" card, so a person sees progress without opening the run.

export type LiveStep = { stepKey: string; status: string };
export type LivePlan = { steps?: { agent: string }[] } | null;
export type LivePhase =
  | { kind: "planning" }
  | { kind: "agent"; agent: string }
  | { kind: "consolidating" }
  | { kind: "review" }
  | { kind: "idle" };

export type LiveSummary = { done: number; total: number | null; phase: LivePhase };

// The job is the plan, each specialist, the consolidation and the review. Until the Director has
// planned it the total is not known. A revision round adds steps, but progress never passes the total.
export function summarizeRun(plan: LivePlan, steps: LiveStep[]): LiveSummary {
  const total = plan?.steps ? 1 + plan.steps.length + 2 : null;
  const completed = steps.filter((s) => s.status === "completed").length;
  const done = total == null ? completed : Math.min(completed, total);
  const running = steps.find((s) => s.status === "running");
  let phase: LivePhase;
  if (running) {
    if (running.stepKey.startsWith("spec:")) phase = { kind: "agent", agent: running.stepKey.slice("spec:".length) };
    else if (running.stepKey.startsWith("consolidate")) phase = { kind: "consolidating" };
    else if (running.stepKey.startsWith("qa")) phase = { kind: "review" };
    else phase = { kind: "planning" };
  } else {
    phase = total == null ? { kind: "planning" } : { kind: "idle" };
  }
  return { done, total, phase };
}
