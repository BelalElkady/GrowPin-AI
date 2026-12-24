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

// The agents a run may use. A deliverable with core agents runs those plus any the user asked for
// and nothing else: the Director cannot add more, so a run costs what its type is set up to cost.
// A deliverable without core agents (the custom brief) lets the Director choose among all specialists.
// Only active specialists are ever offered.
export function allowedAgents(core: string[], requested: string[], specialists: string[]): string[] {
  const active = new Set(specialists);
  if (core.length === 0) return [...specialists];
  return [...new Set([...core, ...requested])].filter((a) => active.has(a));
}

// The active specialists that are on the project's team; no team means every one.
export function onTeam(specialists: string[], team: string[] | null | undefined): string[] {
  return team ? specialists.filter((a) => team.includes(a)) : specialists;
}

// Removes the steps for agents outside the allowed set, and the dependencies on them, from a plan
// the Director wrote. Required agents are still checked by validatePlan afterwards.
export function restrictPlan(plan: PlanInput, allowed: string[] | undefined, others: string[] = []): PlanInput {
  if (!allowed) return plan;
  const ok = new Set(allowed);
  const steps = plan.steps.filter((s) => ok.has(s.agent)).map((s) => ({ ...s, depends_on: s.depends_on.filter((d) => ok.has(d) || others.includes(d)) }));
  return steps.length === plan.steps.length && steps.every((s, i) => s.depends_on.length === plan.steps[i].depends_on.length) ? plan : { ...plan, steps };
}

// The reasons are for the run's step record, never for a prompt.
export function validatePlan(plan: PlanInput, o: PlanCheck): PlanValidation {
  const reasons: string[] = [];
  const steps = plan.steps;
  if (!steps.length && !o.mayBeEmpty) reasons.push("the plan has no steps");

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
  const others = new Set(o.others);
  for (const s of steps)
    for (const d of s.depends_on) if (!inPlan.has(d) && !others.has(d)) reasons.push(`${s.agent} depends on ${d}, which is not in the plan`);

  const omitted = new Map(plan.omissions.map((x) => [x.agent, x.reason.trim()]));
  for (const a of new Set([...o.core, ...o.requested]))
    if (!inPlan.has(a) && !omitted.get(a)) reasons.push(`required agent ${a} is neither planned nor omitted with a reason`);

  if (!reasons.length) {
    const { stuck } = layerOf(steps.map((s) => ({ ...s, depends_on: s.depends_on.filter((d) => inPlan.has(d)) })));
    if (stuck.length) reasons.push(`dependency cycle among: ${stuck.map((s) => s.agent).join(", ")}`);
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, steps };
}
