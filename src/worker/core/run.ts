import { buildSnapshot, renderContext, type Snapshot } from "./context";
import { fillFromSpecialists } from "@/lib/reports/completeness";
import { allowedAgents, layers, type PlanInput } from "./plan";
import { executeStep } from "./step";
import type { Deps, RunPatch, RunRow, StepResult, StepSpec } from "./types";

export type AdvanceState = { state: "done" | "waiting" | "retry_later" };

const DONE: AdvanceState = { state: "done" };
const WAITING: AdvanceState = { state: "waiting" };
const LATER: AdvanceState = { state: "retry_later" };

const FINISHED = new Set([
  "needs_revision",
  "blocked",
  "failed",
  "cancelled",
  "completed",
]);
const isOver = (r: RunRow | null) => !r || FINISHED.has(r.status);
const now = () => new Date().toISOString();

type Output = { narrative: string | null; data: unknown };
type QaData = {
  verdict: "pass" | "needs_revision" | "blocked";
  issues?: {
    severity: string;
    location: string;
    problem: string;
    fix: string;
  }[];
};

const json = (v: unknown) => JSON.stringify(v ?? null, null, 1);

function section(title: string, body: string): string {
  return `\n\n${title}\n${body}`;
}

function answersBlock(run: RunRow): string {
  const qs = Array.isArray(run.questions) ? (run.questions as string[]) : [];
  const as = Array.isArray(run.answers) ? (run.answers as string[]) : [];
  if (!qs.length || !as.length) return "";
  return section(
    "CLIENT ANSWERS",
    qs.map((q, i) => `Q: ${q}\nA: ${as[i] ?? ""}`).join("\n"),
  );
}

function outputBlock(label: string, o: Output): string {
  return `### ${label}\nNarrative:\n${o.narrative ?? ""}\nData:\n${json(o.data)}`;
}

/**
 * Moves a run forward from wherever it stands. Safe to call any number of times: completed
 * steps are reused from the database, never re-run or re-billed. Returns "waiting" when the run
 * needs a human answer the host will deliver later, and "retry_later" when a step must be
 * attempted again after a pause.
 */
export async function advanceRun(
  deps: Deps,
  runId: string,
): Promise<AdvanceState> {
  const { store } = deps;
  let run = await store.getRun(runId);
  if (isOver(run)) return DONE;

  // Ends the run unless the user cancelled (or it finished) in the meantime.
  const end = async (patch: RunPatch): Promise<AdvanceState> => {
    const fresh = await store.getRun(runId);
    if (!isOver(fresh))
      await store.updateRun(runId, { ...patch, finished_at: now() });
    return DONE;
  };
  const reread = async () => {
    run = await store.getRun(runId);
    return !isOver(run);
  };
  // The host is stopping or lost its lease: hand the run back at this stage boundary.
  const halted = () => deps.shouldStop?.() ?? false;
  // Anything short of success: cancelled → done; final failure → fail the run; else later.
  const settle = async (results: StepResult[]): Promise<AdvanceState> => {
    if (!(await reread())) return DONE;
    const failed = results.find((r) => r.status === "failed");
    if (failed && failed.status === "failed")
      return end({ status: "failed", error_code: failed.error });
    return LATER;
  };

  // 1. Start: mark running and take the snapshot once.
  if (run!.status === "queued")
    await store.updateRun(runId, { status: "running", started_at: now() });
  if (!run!.context_snapshot) {
    const k = await store.loadKnowledge(run!.client_id);
    const snapshot = buildSnapshot(
      k,
      run!.brief,
      run!.type_key,
      run!.requested_agents,
    );
    await store.updateRun(runId, {
      context_snapshot: snapshot as unknown as RunPatch["context_snapshot"],
    });
  }
  if (!(await reread())) return DONE;
  if (halted()) return LATER;
  const context = renderContext(run!.context_snapshot as unknown as Snapshot);
  const base = {
    runId,
    language: run!.language as "en" | "ar",
    dependsOn: [] as string[],
    task: null,
  };

  // 2. Plan.
  let plan = run!.plan as PlanInput | null;
  if (!plan) {
    const type = await store.getDeliverableType(run!.type_key);
    const specialists = await store.listSpecialists();
    const core = type?.coreAgents ?? [];
    // Only the deliverable's own agents (and any the user asked for) run; the Director picks from these.
    const allowed = allowedAgents(core, run!.requested_agents, specialists);
    const user =
      context +
      section("AVAILABLE AGENTS", allowed.join(", ")) +
      section(
        "DELIVERABLE TYPE",
        `${run!.type_key}${type ? ` (${type.nameEn})` : ""}. Core agents: ${core.join(", ") || "none"}`,
      ) +
      section("REQUESTED AGENTS", run!.requested_agents.join(", ") || "none");
    const r = await executeStep(deps, {
      ...base,
      stepKey: "plan",
      agentKey: "director_plan",
      kind: "planner",
      userMessage: user,
      planCheck: {
        specialists,
        core,
        requested: run!.requested_agents,
        allowed,
      },
    });
    if (r.status !== "completed") return settle([r]);
    plan = r.data as PlanInput;
    if (!(await reread())) return DONE;
    await store.updateRun(runId, { plan: plan as unknown as RunPatch["plan"] });
  }

  // 3. Clarify.
  if (plan.questions.length && !run!.answers) {
    if (run!.status !== "waiting_for_input")
      await store.updateRun(runId, {
        status: "waiting_for_input",
        questions: plan.questions,
      });
    const w = await deps.waitForAnswers(runId);
    if (w === "pending") return WAITING;
    if (!(await reread())) return DONE;
    // A timeout only cancels when no answer was saved (the wake-up itself may have been lost).
    if (!run!.answers)
      return w === "timeout"
        ? end({ status: "cancelled", error_code: "no_answer" })
        : WAITING;
  }
  const ctx = context + answersBlock(run!);

  // 4. Specialists, layer by layer; independent ones run in parallel.
  const outputs = new Map<string, Output>();
  for (const layer of layers(plan.steps)) {
    if (halted()) return LATER;
    const specs: StepSpec[] = layer.map((s) => ({
      ...base,
      stepKey: `spec:${s.agent}`,
      agentKey: s.agent,
      kind: "specialist",
      requireVisuals: true,
      task: s.task,
      dependsOn: s.depends_on,
      userMessage:
        ctx +
        section("YOUR TASK", s.task) +
        (s.depends_on.length
          ? section(
              "INPUT FROM OTHER SPECIALISTS",
              s.depends_on
                .map((d) => outputBlock(d, outputs.get(d)!))
                .join("\n\n"),
            )
          : ""),
    }));
    const results = await deps.runner.runSpecialists(specs);
    if (!(await reread())) return DONE;
    if (results.some((r) => r.status !== "completed")) return settle(results);
    layer.forEach((s, i) => {
      const r = results[i] as Extract<StepResult, { status: "completed" }>;
      outputs.set(s.agent, { narrative: r.narrative, data: r.data });
    });
  }
  const specialistBlock = section(
    "SPECIALIST OUTPUTS",
    plan.steps
      .map((s) => outputBlock(s.agent, outputs.get(s.agent)!))
      .join("\n\n"),
  );

  // 5. Consolidate, then 6. QA, with at most one automatic revision.
  const consolidate = async (stepKey: string, extra: string) =>
    executeStep(deps, {
      ...base,
      stepKey,
      agentKey: "director_consolidate",
      kind: "consolidator",
      userMessage: ctx + specialistBlock + extra,
    });
  // The report keeps the consolidation's own figures and charts and gains the specialists' where it
  // has too few, so a report is never just text.
  const filled = <T extends { narrative: string | null; data: unknown }>(
    r: T,
  ): T => {
    const merged = fillFromSpecialists(
      run!.type_key,
      {
        narrative: r.narrative ?? "",
        data: (r.data as { data?: unknown } | null)?.data,
      },
      plan!.steps.map((x) => outputs.get(x.agent)?.data),
    );
    return { ...r, data: { ...(r.data as object), data: merged.data } };
  };
  const review = async (stepKey: string, o: Output) =>
    executeStep(deps, {
      ...base,
      stepKey,
      agentKey: "qa_reviewer",
      kind: "qa",
      userMessage:
        ctx +
        section("CONSOLIDATED DELIVERABLE", outputBlock("deliverable", o)),
    });

  if (halted()) return LATER;
  let c = await consolidate("consolidate", "");
  if (c.status !== "completed") return settle([c]);
  c = filled(c);
  if (halted()) return LATER;
  let q = await review("qa", c);
  if (q.status !== "completed") return settle([q]);
  let verdict = (q.data as QaData).verdict;

  if (verdict === "needs_revision") {
    if (!(await reread())) return DONE;
    if (halted()) return LATER;
    if (run!.revision_count === 0)
      await store.updateRun(runId, { revision_count: 1 });
    const issues = (q.data as QaData).issues ?? [];
    const fixes = section(
      "QA FINDINGS TO FIX",
      issues
        .map(
          (i) => `- [${i.severity}] ${i.location}: ${i.problem} Fix: ${i.fix}`,
        )
        .join("\n") || "- (none listed)",
    );
    const previous = section("YOUR PREVIOUS DRAFT", outputBlock("draft", c));
    c = await consolidate("consolidate_r1", previous + fixes);
    if (c.status !== "completed") return settle([c]);
    c = filled(c);
    if (halted()) return LATER;
    q = await review("qa_r1", c);
    if (q.status !== "completed") return settle([q]);
    verdict = (q.data as QaData).verdict;
  }

  // 7. Result. Specialist outputs stay verbatim in their steps; the appendix points at them.
  return end({
    status: verdict === "pass" ? "completed" : verdict,
    qa_verdict: verdict,
    result: {
      narrative: c.narrative,
      data: c.data as RunPatch["result"],
      appendix: plan.steps.map((s) => ({
        agent: s.agent,
        step_key: `spec:${s.agent}`,
      })),
    },
  });
}
