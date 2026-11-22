import type { z } from "zod";
import type { plannerOutput } from "@/lib/ai/schemas";
import type { PlanCheck } from "./types";

export type PlanInput = z.infer<typeof plannerOutput>;
export type PlanStep = PlanInput["steps"][number];

// Bounds that keep a plan storable and answerable (run_steps.task and the answer form).
export const MAX_PLAN_QUESTIONS = 10;
export const MAX_QUESTION_CHARS = 1_000;
export const MAX_TASK_CHARS = 4_000;

export type PlanValidation = { ok: true; steps: PlanStep[] } | { ok: false; reasons: string[] };

// Kahn's algorithm: each layer holds the steps whose dependencies are all in earlier layers.
// Steps caught in a cycle never become ready and are left out.
function layerOf(steps: PlanStep[]): { layers: PlanStep[][]; stuck: PlanStep[] } {
  const out: PlanStep[][] = [];
  const done = new Set<string>();
  let left = [...steps];
  while (left.length) {
    const ready = left.filter((s) => s.depends_on.every((d) => done.has(d)));
    if (!ready.length) break;
    out.push(ready);
    for (const s of ready) done.add(s.agent);
    left = left.filter((s) => !ready.includes(s));
  }
  return { layers: out, stuck: left };
}

export function layers(steps: PlanStep[]): PlanStep[][] {
  return layerOf(steps).layers;
}

// The reasons are for the run's step record, never for a prompt.
export function validatePlan(plan: PlanInput, o: PlanCheck): PlanValidation {
  const reasons: string[] = [];
  const steps = plan.steps;
  if (!steps.length) reasons.push("the plan has no steps");

  if (plan.questions.length > MAX_PLAN_QUESTIONS) reasons.push(`more than ${MAX_PLAN_QUESTIONS} questions`);
  if (plan.questions.some((q) => q.length > MAX_QUESTION_CHARS)) reasons.push("a question is too long");
  for (const s of steps) if (s.task.length > MAX_TASK_CHARS) reasons.push(`the task for ${s.agent} is too long`);

  const agents = steps.map((s) => s.agent);
  const specialists = new Set(o.specialists);
  for (const a of new Set(agents)) {
    if (!specialists.has(a)) reasons.push(`unknown or inactive agent: ${a}`);
    if (agents.filter((x) => x === a).length > 1) reasons.push(`agent appears twice: ${a}`);
  }
  const inPlan = new Set(agents);
  for (const s of steps)
    for (const d of s.depends_on) if (!inPlan.has(d)) reasons.push(`${s.agent} depends on ${d}, which is not in the plan`);

  const omitted = new Map(plan.omissions.map((x) => [x.agent, x.reason.trim()]));
  for (const a of new Set([...o.core, ...o.requested]))
    if (!inPlan.has(a) && !omitted.get(a)) reasons.push(`required agent ${a} is neither planned nor omitted with a reason`);

  if (!reasons.length) {
    const { stuck } = layerOf(steps);
    if (stuck.length) reasons.push(`dependency cycle among: ${stuck.map((s) => s.agent).join(", ")}`);
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, steps };
}
