import { buildSystemPrompt } from "@/lib/ai/contract";
import type { ModelResult } from "@/lib/ai/openrouter";
import { calendarOutputFor, jsonSchemaFor, type AgentKind } from "@/lib/ai/schemas";
import { parseStructured } from "@/lib/ai/structured";
import {
  FINAL,
  MAX_STEP_ATTEMPTS,
  MODEL_TIMEOUT_MS,
  type StepError,
} from "./limits";
import { calendarGaps, type CalendarPost } from "@/lib/reports/calendar";
import { specialistGaps } from "@/lib/reports/completeness";
import { validatePlan, type PlanInput, restrictPlan } from "./plan";
import type { Deps, StepOutcome, StepResult, StepSpec } from "./types";

type Billing = Pick<
  StepOutcome,
  "version" | "model" | "tokensIn" | "tokensOut" | "costUsd" | "latencyMs"
>;

// Errors that mean "the model answered, but not usably": the attempt is incomplete.
const INCOMPLETE = new Set<StepError>([
  "invalid_output",
  "truncated",
  "invalid_plan",
]);

// A rejected earlier attempt left its reasons on the step; the next attempt is told exactly what to fix.
function feedbackBlock(previous: unknown): string {
  const f = (previous as { feedback?: unknown } | null)?.feedback;
  if (!Array.isArray(f) || f.length === 0) return "";
  const lines = f
    .filter((x): x is string => typeof x === "string")
    .map((x) => `- ${x}`);
  const nl = String.fromCharCode(10);
  return lines.length
    ? `${nl}${nl}=== YOUR PREVIOUS ANSWER WAS REJECTED. FIX THIS ===${nl}${lines.join(nl)}${nl}`
    : "";
}

function narrativeOf(kind: AgentKind, data: unknown): string | null {
  const d = data as Record<string, unknown>;
  const v =
    kind === "planner" ? d.objective : kind === "qa" ? d.summary : d.narrative;
  return typeof v === "string" ? v : null;
}

/**
 * Runs one attempt of one step, at most once per claim. Safe to call again at any time:
 * a completed step returns its stored output without a model call, a step held by another
 * worker returns busy, and a step out of attempts returns its last error.
 */
export async function executeStep(
  deps: Pick<Deps, "store" | "callModel">,
  spec: StepSpec,
): Promise<StepResult> {
  const { store } = deps;
  const claim = await store.claimStep(
    spec.runId,
    spec.stepKey,
    spec.agentKey,
    spec.dependsOn,
    spec.task,
  );
  if (!claim) return { status: "busy" };
  const { step, claimed } = claim;
  if (step.status === "completed")
    return { status: "completed", narrative: step.narrative, data: step.data };
  if (!claimed) {
    if (step.status === "failed" || step.status === "incomplete")
      return {
        status: "failed",
        error: (step.error_code as StepError | null) ?? "upstream",
      };
    return { status: "busy" };
  }

  const lastAttempt = step.attempt >= MAX_STEP_ATTEMPTS;
  const finish = async (
    o: Omit<StepOutcome, "agentKey"> & { agentKey?: string },
  ) => store.finishStep(step.id, { agentKey: spec.agentKey, ...o });
  const failWith = async (
    error: StepError,
    base: Partial<Billing> = {},
    data: unknown = null,
  ): Promise<StepResult> => {
    await finish({
      status: INCOMPLETE.has(error) ? "incomplete" : "failed",
      narrative: null,
      data,
      error,
      version: null,
      model: null,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: null,
      latencyMs: 0,
      outcome: error,
      ...base,
    });
    return FINAL.has(error) || lastAttempt
      ? { status: "failed", error }
      : { status: "retry", error };
  };

  // The ceiling is checked before every call. Calls already in flight may overshoot it.
  const run = await store.getRun(spec.runId);
  if (!run) return { status: "busy" };
  if ((await store.runCost(spec.runId)) >= Number(run.cost_ceiling_usd))
    return failWith("cost_ceiling");

  const agent = await store.getAgent(spec.agentKey);
  if (!agent) return failWith("not_configured");

  const res: ModelResult = await deps.callModel(
    {
      model: agent.model,
      system: buildSystemPrompt({
        body: agent.body,
        kind: agent.kind,
        language: spec.language,
        calendarFields: spec.calendarFields,
        channel: spec.channel,
      }),
      user: spec.userMessage + feedbackBlock(step.data),
      maxTokens: agent.maxTokens,
      temperature: agent.temperature,
      jsonSchema: jsonSchemaFor(agent.kind, spec.calendarFields),
    },
    { timeoutMs: MODEL_TIMEOUT_MS },
  );
  const billed: Billing = {
    version: agent.version,
    model: agent.model,
    tokensIn: res.usage?.tokensIn ?? 0,
    tokensOut: res.usage?.tokensOut ?? 0,
    costUsd: res.usage?.costUsd ?? null,
    latencyMs: res.latencyMs,
  };
  if (!res.ok) return failWith(res.error, billed);

  const parsed = parseStructured(agent.kind, res.text, spec.calendarFields && calendarOutputFor(spec.calendarFields));
  if (!parsed.ok)
    return failWith("invalid_output", billed, { issues: parsed.issues });
  // A specialist that sent words only is asked again, told what is missing. Its last attempt is
  // accepted as it is, so this never fails a run by itself.
  if (spec.requireVisuals && !lastAttempt) {
    const gaps = specialistGaps(parsed.data);
    if (gaps.length) return failWith("invalid_output", billed, { feedback: gaps });
  }
  // A batch of posts that is short, in the wrong language or missing a lead capture is asked again
  // the same way; the last attempt keeps whatever was written.
  if (spec.calendarSlots && !lastAttempt) {
    const rules = spec.channel ? { channel: spec.channel, words: spec.words ?? null, language: spec.postLanguage ?? null } : undefined;
    const gaps = calendarGaps(spec.calendarSlots, (parsed.data as { posts: CalendarPost[] }).posts, spec.calendarFields, rules);
    if (gaps.length) return failWith("invalid_output", billed, { feedback: gaps });
  }
  if (spec.reportCheck && !lastAttempt && !feedbackBlock(step.data)) {
    const gaps = spec.reportCheck(parsed.data);
    if (gaps.length) return failWith("invalid_output", billed, { feedback: gaps });
  }
  if (agent.kind === "planner" && spec.planCheck) {
    const v = validatePlan(
      restrictPlan(parsed.data as PlanInput, spec.planCheck.allowed, spec.planCheck.others),
      spec.planCheck,
    );
    if (!v.ok) return failWith("invalid_plan", billed, { reasons: v.reasons });
  }

  // What is saved and used is the plan after the allowed-agents rule.
  const out =
    agent.kind === "planner" && spec.planCheck
      ? restrictPlan(parsed.data as PlanInput, spec.planCheck.allowed, spec.planCheck.others)
      : parsed.data;
  const narrative = narrativeOf(agent.kind, out);
  await finish({
    status: "completed",
    narrative,
    data: out,
    error: null,
    outcome: "ok",
    ...billed,
  });
  return { status: "completed", narrative, data: out };
}
