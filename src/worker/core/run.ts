import { calendarPlan, languageName } from "./calendar-plan";
import { buildSnapshot, renderContext, type Snapshot } from "./context";
import { batches, calendarSkeleton, mergePosts, plannedSlots, type CalendarPost, type CalendarSlot } from "@/lib/reports/calendar";
import { calendarSpec, type CalendarSpec, type PostField } from "@/lib/reports/calendar-options";
import { guideText } from "@/lib/reports/channels";
import { costLine, type PlanBudget } from "@/lib/reports/budget";
import { fillFromSpecialists, mustCarry, writerGaps } from "@/lib/reports/completeness";
import type { ReportData } from "@/lib/reports/model";
import { CALENDAR_CONTEXT_CHARS, CALENDAR_PARALLEL } from "./limits";
import { accountCheck } from "./account-check";
import { checkPlanAccounts, savedPlanAccounts } from "./plan-accounts";
import { allowedAgents, layers, onTeam, type PlanInput } from "./plan";
import {
  briefSpec, COMBINE_AGENT, departmentsOf, fixedRoute, managersIn, mergeBriefs, ownWork, partTitle, readsBriefFirst,
  ROUTE_AGENT, routeSpec, SIGNOFF_AGENT, withoutRetired, writerRole, type RunNeeds, type TeamPlan,
} from "./hierarchy";
import { playbookAgents, playbookBrief, playbookCheck, playbookPart, playbookReport, playbookRoute } from "./playbooks";
import { departmentOf, type Manager } from "@/lib/runs/departments";
import { section } from "./section";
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

// What the planner, the writer and the check are told about the chosen channel. Nothing for a
// calendar answered before channels were chosen.
function channelBlock(spec: CalendarSpec | null, language: "ar" | "en" | null = null): string {
  if (!spec?.channel) return "";
  return (
    section("CHANNEL GUIDE", guideText(spec.channel)) +
    (spec.audience ? section("AUDIENCE NOTE FROM THE AGENCY", spec.audience) : "") +
    (spec.words ? section("ARTICLE", `About ${spec.words} words, in ${languageName(language ?? spec.language)}.`) : "")
  );
}

// What the writer of one batch reads: the client, the strategy, every planned post (so ideas are
// not repeated) and the posts to write now.
function writerMessage(context: string, run: RunRow, plan: PlanInput, outputs: Map<string, Output>, slots: CalendarSlot[], batch: CalendarSlot[], channel: string): string {
  const strategy = plan.steps
    .map((s) => `### ${s.agent}\n${(outputs.get(s.agent)?.narrative ?? "").slice(0, 4_000)}`)
    .join("\n\n");
  return (
    context.slice(0, CALENDAR_CONTEXT_CHARS) +
    answersBlock(run) +
    section("TODAY", run.created_at.slice(0, 10)) +
    channel +
    section("CONTENT STRATEGY", strategy) +
    section(
      "CALENDAR PLAN (every post, so that no idea repeats)",
      slots.map((s) => `${s.ref} | ${s.date} | ${s.category} | ${s.topic}`).join("\n"),
    ) +
    section("POSTS TO WRITE (JSON)", JSON.stringify(batch))
  );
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
  // A calendar that passed goes to the Content board by itself. The run is finished either way: the
  // button on the report does the same.
  const sendCalendar = async () => {
    try {
      await store.sendCalendar(runId);
    } catch (e) {
      console.error(`run ${runId}: the calendar was not added to the board (${e instanceof Error ? e.name : "error"})`);
    }
  };
  const passedCalendar = (r: RunRow | null) => r?.type_key === "content_calendar" && r.status === "completed" && r.qa_verdict === "pass";
  if (isOver(run)) {
    // The worker may have stopped between finishing the run and this.
    if (passedCalendar(run)) await sendCalendar();
    return DONE;
  }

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
    await deps.refreshSystems?.(run!.client_id);
    // A refresh cut short by a stop must not leave its old figures in the run for good.
    if (halted()) return LATER;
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
  const snapshot = run!.context_snapshot as unknown as Snapshot;
  const context = renderContext(snapshot);
  const budget: PlanBudget | null = snapshot.budget ?? null;
  const playbook = snapshot.playbook ?? null;
  const base = {
    runId,
    language: run!.language as "en" | "ar",
    dependsOn: [] as string[],
    task: null,
  };

  // A content calendar started with answers: they say what to make.
  const answered = run!.type_key === "content_calendar" ? calendarSpec(run!.options, run!.created_at.slice(0, 10)) : null;
  // A step the worker settles by itself: kept like any other, with no model call and no cost.
  const record = async (stepKey: string, agentKey: string, narrative: string | null, data: unknown) => {
    const claim = await store.claimStep(runId, stepKey, agentKey, [], null);
    if (!claim) return null;
    if (claim.claimed)
      await store.finishStep(claim.step.id, {
        status: "completed",
        narrative,
        data,
        error: null,
        agentKey,
        version: null,
        model: null,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: null,
        latencyMs: 0,
        outcome: "ok",
      });
    // What an earlier pass settled stays, even when the answer would be different now.
    return { data: claim.claimed ? data : claim.step.data };
  };

  // 2. Plan.
  let plan = run!.plan as TeamPlan | null;
  // What the client's connected accounts showed: for Marketing, the final writer and the quality check.
  let accounts = plan?.managers?.includes("marketing") ? await savedPlanAccounts(store, runId) : "";
  if (!plan && !answered && run!.flow === 2) {
    // The Commercial Director's direction, then every needed manager's brief at once, then one plan.
    const type = await store.getDeliverableType(run!.type_key);
    const core = type?.coreAgents ?? [];
    // The playbook's specialists join like the deliverable's optional ones: when they are on the team.
    const optional = [...new Set([...(type?.optionalAgents ?? []), ...playbookAgents(playbook)])].filter((a) => !core.includes(a));
    const managed = type?.managers ?? [];
    const named = [...core, ...optional];
    const requested = withoutRetired(run!.requested_agents);
    const specialists = withoutRetired(onTeam(await store.listSpecialists(), run!.team));
    const needs: RunNeeds = {
      typeKey: run!.type_key,
      typeName: type?.nameEn ?? null,
      core,
      optional,
      requested,
      // Naming nobody offers everyone, unless the deliverable names its managers.
      allowed: !named.length && managed.length ? requested.filter((a) => specialists.includes(a)) : allowedAgents(named, requested, specialists),
      managers: managed,
    };
    // Every agent this deliverable uses is switched off.
    if (!needs.allowed.length && !managed.length) return end({ status: "failed", error_code: "not_configured" });
    let route: PlanInput;
    if (readsBriefFirst(needs.typeKey, core, managed)) {
      const r = await executeStep(deps, routeSpec(base, context + playbookRoute(playbook), needs));
      if (r.status !== "completed") return settle([r]);
      route = r.data as PlanInput;
    } else {
      const fixed = fixedRoute(departmentsOf(needs.allowed, managed), base.language);
      const saved = await record("plan", ROUTE_AGENT, fixed.objective, fixed);
      if (!saved) return DONE;
      route = saved.data as PlanInput;
    }
    if (!(await reread())) return DONE;
    if (halted()) return LATER;
    const managers = managersIn(route);
    let checked: TeamPlan["accounts"];
    if (managers.includes("marketing")) {
      const r = await checkPlanAccounts(deps, run!);
      if (r.state === "busy") return settle([{ status: "busy" }]);
      if (!(await reread())) return DONE;
      if (halted()) return LATER;
      accounts = r.block;
      checked = r.accounts;
    }
    const briefs = await deps.runner.runSpecialists(
      managers.map((m) => briefSpec(base, context + (m === "marketing" ? accounts : "") + playbookBrief(playbook, m), needs, route, m)),
    );
    if (!(await reread())) return DONE;
    if (briefs.some((r) => r.status !== "completed")) return settle(briefs);
    plan = mergeBriefs(
      route,
      managers.map((manager, i) => ({ manager, plan: (briefs[i] as Extract<StepResult, { status: "completed" }>).data as PlanInput })),
      route.steps.find((s) => s.agent === "commercial")?.task ?? null,
    );
    if (checked !== undefined) plan = { ...plan, accounts: checked };
    await store.updateRun(runId, { plan: plan as unknown as RunPatch["plan"] });
  }
  if (!plan && answered) {
    const fixed = calendarPlan(answered, run!.requested_agents, onTeam(await store.listSpecialists(), run!.team));
    if (!fixed) return end({ status: "failed", error_code: "not_configured" });
    if (!(await record("plan", "director_plan", fixed.objective, fixed))) return DONE;
    plan = fixed;
    if (!(await reread())) return DONE;
    await store.updateRun(runId, { plan: fixed as unknown as RunPatch["plan"] });
  }
  if (!plan) {
    const type = await store.getDeliverableType(run!.type_key);
    const specialists = onTeam(await store.listSpecialists(), run!.team);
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

  const isCalendar = run!.type_key === "content_calendar";

  // A calendar for an Instagram account or a Facebook Page is planned from what that account shows.
  let accountBlock = "";
  if (answered && (answered.channel === "instagram" || answered.channel === "facebook")) {
    if (halted()) return LATER;
    const check = await accountCheck(deps, run!, answered.channel);
    if (check.state === "busy") return settle([{ status: "busy" }]);
    if (!(await reread())) return DONE;
    accountBlock = check.block;
  }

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
        // A calendar is dated from today; no model knows the date.
        (isCalendar ? section("TODAY", run!.created_at.slice(0, 10)) : "") +
        (s.agent === "content_social" ? channelBlock(answered) + accountBlock : "") +
        (departmentOf(s.agent) === "marketing" ? accounts : "") +
        playbookPart(playbook, s.agent) +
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
  const specialistBlock = plan.steps.length
    ? section(
        "SPECIALIST OUTPUTS",
        plan.steps
          .map((s) => outputBlock(s.agent, outputs.get(s.agent)!))
          .join("\n\n"),
      )
    : "";

  // A content calendar's posts are written in full from the dates the specialists planned, a few
  // posts to a step, so each is billed once and a failed batch is retried alone.
  const listed = plan.steps.map((s) => ({ agent: s.agent, data: outputs.get(s.agent)?.data }));
  const slots = !isCalendar ? [] : answered ? plannedSlots(answered, listed) : calendarSkeleton(listed);
  const posts: CalendarPost[] = [];
  // Which posts each step writes: four at a time, or for a blog one article in one language.
  const written: { refs: number[]; fields?: PostField[]; language: "ar" | "en" | null }[] = answered
    ? answered.batches(slots.map((s) => s.ref))
    : batches(slots).map((b) => ({ refs: b.map((s) => s.ref), language: null }));
  for (let from = 0; from < written.length; from += CALENDAR_PARALLEL) {
    if (halted()) return LATER;
    const specs: StepSpec[] = written.slice(from, from + CALENDAR_PARALLEL).map(({ refs, fields, language }, i) => {
      const batch = slots.filter((s) => refs.includes(s.ref));
      return {
        ...base,
        stepKey: `cal:${from + i + 1}`,
        agentKey: answered?.writer ?? "calendar_writer",
        kind: "calendar",
        task: language
          ? `Write the ${languageName(language)} article ${refs[0]} of ${slots.length}.`
          : `Write posts ${refs[0]} to ${refs[refs.length - 1]} of ${slots.length}.`,
        calendarSlots: batch,
        calendarFields: fields,
        channel: answered?.channel,
        words: answered?.words,
        postLanguage: language,
        userMessage: writerMessage(context, run!, plan!, outputs, slots, batch, channelBlock(answered, language)),
      };
    });
    const results = await deps.runner.runSpecialists(specs);
    if (!(await reread())) return DONE;
    if (results.some((r) => r.status !== "completed")) return settle(results);
    for (const r of results)
      if (r.status === "completed") posts.push(...(r.data as { posts: CalendarPost[] }).posts);
  }

  // Each manager checks its specialists' work and writes its department's part. Alone, its part is the
  // final report, so there is nothing to combine first.
  const managers = plan.managers;
  // Some managers also do work of their own, from the consultant's prices and margins.
  const handsOn = (m: Manager) => !!plan!.handsOn?.includes(m);
  const own = (m: Manager) => (handsOn(m) ? ownWork(m) : "");
  const hasTeam = (m: Manager) => plan!.steps.some((s) => s.by === m);
  const parts: { manager: Manager; output: Output }[] = [];
  let author = "director_consolidate";
  let material = specialistBlock;
  if (managers?.length === 1) {
    author = COMBINE_AGENT[managers[0]];
    material = writerRole(managers[0], true, hasTeam(managers[0])) + own(managers[0]) + playbookPart(playbook, managers[0]) + specialistBlock;
  } else if (managers) {
    author = SIGNOFF_AGENT;
    if (managers.length) {
      if (halted()) return LATER;
      const work = (by: string) =>
        plan!.steps.filter((s) => s.by === by).map((s) => outputBlock(s.agent, outputs.get(s.agent)!)).join("\n\n");
      const consultant = work("commercial");
      const results = await deps.runner.runSpecialists(
        managers.map((m) => ({
          ...base,
          stepKey: `combine:${m}`,
          agentKey: COMBINE_AGENT[m],
          kind: "consolidator",
          // Work nobody else did must come with figures and something to draw, like a specialist's.
          requireVisuals: handsOn(m),
          userMessage:
            ctx +
            (m === "marketing" ? accounts : "") +
            writerRole(m, false, hasTeam(m)) +
            own(m) +
            playbookPart(playbook, m) +
            (hasTeam(m) ? section("SPECIALIST OUTPUTS", work(m)) : "") +
            (handsOn(m) && consultant ? section("THE COMMERCIAL CONSULTANT'S WORK", consultant) : ""),
        })),
      );
      if (!(await reread())) return DONE;
      if (results.some((r) => r.status !== "completed")) return settle(results);
      managers.forEach((manager, i) => parts.push({ manager, output: results[i] as Extract<StepResult, { status: "completed" }> }));
      material =
        section("DEPARTMENTS' PARTS", parts.map((p) => outputBlock(partTitle(p.manager), p.output)).join("\n\n")) +
        (consultant ? section("THE COMMERCIAL CONSULTANT'S CHECK", consultant) : "");
    }
  }

  // 5. Consolidate, then 6. QA, with at most one automatic revision.
  const carry = mustCarry(run!.type_key, budget);
  const worked = [...plan.steps.map((s) => outputs.get(s.agent)?.data), ...parts.filter((p) => handsOn(p.manager)).map((p) => p.output.data)];
  const consolidate = async (stepKey: string, extra: string) =>
    executeStep(deps, {
      ...base,
      stepKey,
      agentKey: author,
      kind: "consolidator",
      requireVisuals: managers?.length === 1 && handsOn(managers[0]),
      userMessage: ctx + accounts + material + (carry && section("WHAT THE REPORT MUST CARRY", carry)) + playbookReport(playbook) + extra,
      reportCheck: carry ? (data) => writerGaps(run!.type_key, data, worked, budget) : undefined,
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
      worked,
      budget,
    );
    // The written posts are the calendar; whatever the consolidation listed gives way to them.
    const data = slots.length ? { ...merged.data, calendar: mergePosts(slots, posts, answered?.channel ?? null) } : merged.data;
    return { ...r, data: { ...(r.data as object), data } };
  };
  // A draft sent back for revision leaves the posts out: they are not the consolidation's to rewrite.
  const withoutPosts = (o: Output): Output => {
    const d = o.data as { data?: object } | null;
    return slots.length && d?.data ? { narrative: o.narrative, data: { ...d, data: { ...d.data, calendar: [] } } } : o;
  };
  const review = async (stepKey: string, o: Output) =>
    executeStep(deps, {
      ...base,
      stepKey,
      agentKey: "qa_reviewer",
      kind: "qa",
      userMessage:
        ctx +
        channelBlock(answered) +
        accounts +
        playbookCheck(playbook) +
        section("CONSOLIDATED DELIVERABLE", outputBlock("deliverable", o)) +
        costBlock(o),
    });

  // The sum is done here: a model asked to add up a column gets it wrong.
  const costBlock = (o: Output) => {
    const activities = (o.data as { data?: ReportData } | null)?.data?.activities ?? [];
    return activities.length ? section("ACTIVITY COSTS (added up by the system, not by the writer)", costLine(activities, budget)) : "";
  };

  // The result. Specialist outputs stay verbatim in their steps; the appendix points at them.
  const finishWith = async (o: Output, verdict: QaData["verdict"] | "not_checked") => {
    await end({
      status: verdict === "pass" || verdict === "not_checked" ? "completed" : verdict,
      qa_verdict: verdict,
      result: {
        narrative: o.narrative,
        data: o.data as RunPatch["result"],
        appendix: [
          ...(managers && managers.length > 1 ? managers.map((m) => ({ agent: COMBINE_AGENT[m], step_key: `combine:${m}` })) : []),
          ...plan!.steps.map((s) => ({ agent: s.agent, step_key: `spec:${s.agent}` })),
        ],
      },
    });
    if (isCalendar && passedCalendar(await store.getRun(runId))) await sendCalendar();
    return DONE;
  };
  const summarize = !answered || answered.summary;

  if (halted()) return LATER;
  let c: Extract<StepResult, { status: "completed" }>;
  if (summarize) {
    const r = await consolidate("consolidate", "");
    if (r.status !== "completed") return settle([r]);
    c = filled(r);
  } else {
    // No summary was asked for: the content plan's own overview is the report's text.
    const own = outputs.get("content_social")!;
    c = filled({ status: "completed" as const, narrative: own.narrative, data: own.data });
    if (!(await record("consolidate", "director_consolidate", c.narrative, withoutPosts(c).data))) return DONE;
    if (!(await reread())) return DONE;
  }
  if (answered && !answered.review) return finishWith(c, "not_checked");
  if (halted()) return LATER;
  let q = await review("qa", c);
  if (q.status !== "completed") return settle([q]);
  let verdict = (q.data as QaData).verdict;

  // A revision rewrites the summary; without one there is nothing to pay to have rewritten.
  if (verdict === "needs_revision" && summarize) {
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
    const previous = section("YOUR PREVIOUS DRAFT", outputBlock("draft", withoutPosts(c)));
    const r = await consolidate("consolidate_r1", previous + fixes);
    if (r.status !== "completed") return settle([r]);
    c = filled(r);
    if (halted()) return LATER;
    q = await review("qa_r1", c);
    if (q.status !== "completed") return settle([q]);
    verdict = (q.data as QaData).verdict;
  }

  // 7. Result.
  return finishWith(c, verdict);
}
