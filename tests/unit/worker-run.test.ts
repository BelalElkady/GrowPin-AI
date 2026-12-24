import { describe, expect, it } from "vitest";
import type { ModelRequest, ModelResult } from "@/lib/ai/openrouter";
import { cannedOutput } from "@/lib/ai/schemas";
import { advanceRun } from "@/worker/core/run";
import { executeStep } from "@/worker/core/step";
import type { ClientKnowledge, Deps, RunRow, StepSpec } from "@/worker/core/types";
import { createFakeStore, EMPTY_KNOWLEDGE, makeRun, modelError, okJson, scriptedModel } from "./worker-fake-store";

const agentOf = (req: ModelRequest) => /^PROMPT-([a-z0-9_]+)/.exec(req.system)?.[1] ?? "?";
const step = (agent: string, depends_on: string[] = []) => ({ agent, task: `Do ${agent}`, depends_on, rationale: "r" });
const GOOD_PLAN = {
  ...(cannedOutput("planner") as object),
  objective: "Win leads",
  steps: [step("strategy"), step("paid_media", ["strategy"]), step("crm_automation", ["strategy"]), step("commercial", ["paid_media", "crm_automation"])],
};
const qa = (verdict: "pass" | "needs_revision" | "blocked") => ({
  ...(cannedOutput("qa") as object),
  verdict,
  issues: verdict === "pass" ? [] : [{ severity: "major", location: "roadmap", problem: "QA-ISSUE-TEXT", fix: "Fix it" }],
});
const spec = (agent: string) => ({ ...(cannedOutput("specialist") as object), narrative: `NARR-${agent}` });

const report = (narrative: string) => ({ ...(cannedOutput("consolidator") as { data: object }), narrative });

type Overrides = Partial<Record<string, ModelResult | ((req: ModelRequest, n: number) => ModelResult)>>;

function harness(o: { run?: Partial<RunRow>; knowledge?: ClientKnowledge; replies?: Overrides; wait?: () => "answered" | "timeout" | "pending" } = {}) {
  const f = createFakeStore({ runs: [makeRun(o.run)], knowledge: o.knowledge });
  const counts: Record<string, number> = {};
  const model = scriptedModel((req) => {
    const a = agentOf(req);
    counts[a] = (counts[a] ?? 0) + 1;
    const r = o.replies?.[a];
    if (r) return typeof r === "function" ? r(req, counts[a]) : r;
    if (a === "director_plan") return okJson(GOOD_PLAN);
    if (a === "qa_reviewer") return okJson(qa("pass"));
    if (a === "director_consolidate") return okJson(report("CONSOLIDATED"));
    return okJson(spec(a));
  });
  const layers: string[][] = [];
  const deps: Deps = {
    store: f.store,
    callModel: model.fn,
    runner: {
      async runSpecialists(specs: StepSpec[]) {
        layers.push(specs.map((s) => s.agentKey).sort());
        return Promise.all(specs.map((s) => executeStep(deps, s)));
      },
    },
    waitForAnswers: async () => (o.wait ? o.wait() : "pending"),
  };
  const order = () => model.requests.map(agentOf);
  return { f, deps, model, layers, order, run: () => f.runs.get("run-1")! };
}

describe("advanceRun", () => {
  it("brings the sales figures up to date before its picture of the client, once", async () => {
    const h = harness();
    const seen: string[] = [];
    const load = h.f.store.loadKnowledge;
    h.f.store.loadKnowledge = async (id) => {
      seen.push(`load ${id}`);
      return load(id);
    };
    h.deps.refreshSystems = async (id) => void seen.push(`refresh ${id}`);
    await advanceRun(h.deps, "run-1");
    await advanceRun(h.deps, "run-1");
    expect(seen).toEqual(["refresh client-1", "load client-1"]);
  });

  it("takes no picture of the client when the worker stops during the refresh", async () => {
    const h = harness();
    let stop = false;
    h.deps.shouldStop = () => stop;
    h.deps.refreshSystems = async () => void (stop = true);
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(h.run().context_snapshot).toBeNull();
  });

  it("fills the report's figures and charts from the specialists when the consolidation left them out", async () => {
    const bare = { narrative: "CONSOLIDATED", data: { metrics: [], charts: [], roadmap: [], calendar: [], risks: [], assumptions: [], data_gaps: [] } };
    const h = harness({ run: { type_key: "lead_gen_90" }, replies: { director_consolidate: okJson(bare) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    await advanceRun(h.deps, "run-1");
    const result = h.run().result as { narrative: string; data: { data: { metrics: unknown[]; charts: unknown[] } } };
    expect(result.narrative).toBe("CONSOLIDATED");
    expect(result.data.data.metrics.length).toBeGreaterThan(0);
    expect(result.data.data.charts.length).toBeGreaterThan(0);
  });

  it("sends a short report back once, saying what is missing, and never a second time", async () => {
    const thin = report("CONSOLIDATED");
    const h = harness({ replies: { director_consolidate: okJson({ ...thin, data: { ...thin.data, activities: [] } }) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    const asked = h.model.requests.filter((r) => agentOf(r) === "director_consolidate");
    expect(asked).toHaveLength(2);
    expect(asked[0].user).toContain("WHAT THE REPORT MUST CARRY");
    expect(asked[0].user).toContain("At least 6 metrics, 3 charts, 3 roadmap items and 10 activities");
    expect(asked[1].user).toContain("the report has only 0 of 10 activities");
    expect(asked[1].user).toContain("Never invent a figure");
    expect(h.run().status).toBe("completed");
  });

  it("checks the costs against the profile's budget, keeps the budget with the report and tells the reviewer the sum", async () => {
    const h = harness({
      knowledge: {
        ...EMPTY_KNOWLEDGE,
        facts: [
          { field: "currency", value: "EGP", source: "client_provided" },
          { field: "budget", value: { amount: 500, currency: "EGP", period: "month" }, source: "client_provided" },
        ],
      },
    });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    await advanceRun(h.deps, "run-1");
    const asked = h.model.requests.filter((r) => agentOf(r) === "director_consolidate");
    expect(asked[0].user).toContain("The budget for this whole plan, from start to end, is 1500 EGP");
    expect(asked[1].user).toContain("the activity costs add up to 2,550 EGP, and the budget for the whole plan is 1,500 EGP");
    expect(h.run().result).toMatchObject({ data: { data: { budget: { value: 1500, currency: "EGP" } } } });
    const review = h.model.requests.find((r) => agentOf(r) === "qa_reviewer")!;
    expect(review.user).toContain("Known costs: 2,550 EGP over 9 of 10 activities");
    expect(h.f.sent).toEqual([]);
  });

  it("runs only the deliverable's own agents when the Director plans more", async () => {
    // The fake type's core agents are strategy, paid_media, crm_automation and commercial.
    const wide = { ...GOOD_PLAN, steps: [...GOOD_PLAN.steps, step("seo"), step("creative", ["seo"]), step("analytics")] };
    const h = harness({ replies: { director_plan: okJson(wide) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    const ran = h.order().filter((a) => !["director_plan", "director_consolidate", "qa_reviewer"].includes(a)).sort();
    expect(ran).toEqual(["commercial", "crm_automation", "paid_media", "strategy"]);
    expect((h.run().plan as { steps: { agent: string }[] }).steps.map((x) => x.agent)).toEqual(["strategy", "paid_media", "crm_automation", "commercial"]);
    expect(h.run().status).toBe("completed");
  });

  it("offers the Director only the allowed agents, including ones the user asked for", async () => {
    const h = harness({ run: { requested_agents: ["seo"] }, replies: { director_plan: okJson({ ...GOOD_PLAN, steps: [...GOOD_PLAN.steps, step("seo")] }) } });
    await advanceRun(h.deps, "run-1");
    const user = h.model.requests[0].user as string;
    // The section heading is followed by one line listing the agents.
    const line = user.split("AVAILABLE AGENTS")[1]?.split(String.fromCharCode(10)).find((l, i) => i > 0 && l.trim()) ?? user;
    expect(line).toContain("seo");
    expect(line).toContain("strategy");
    expect(line).not.toContain("creative");
    expect(h.order()).toContain("seo");
  });

  it("uses only agents on the project's team", async () => {
    const wide = { ...GOOD_PLAN, steps: [step("seo"), step("creative"), step("commercial")] };
    const h = harness({ run: { type_key: "custom", team: ["commercial", "seo"] }, replies: { director_plan: okJson(wide) } });
    await advanceRun(h.deps, "run-1");
    const ran = h.order().filter((a) => !["director_plan", "director_consolidate", "qa_reviewer"].includes(a)).sort();
    expect(ran).toEqual(["commercial", "seo"]);
    const line = (h.model.requests[0].user as string).split("AVAILABLE AGENTS")[1];
    expect(line.split("DELIVERABLE TYPE")[0]).not.toContain("creative");
  });

  it("runs plan, parallel specialists, consolidation and QA to completed", async () => {
    const h = harness();
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.layers).toEqual([["strategy"], ["crm_automation", "paid_media"], ["commercial"]]);
    const order = h.order();
    expect(order[0]).toBe("director_plan");
    expect(order.slice(-2)).toEqual(["director_consolidate", "qa_reviewer"]);
    const run = h.run();
    expect(run).toMatchObject({ status: "completed", qa_verdict: "pass", revision_count: 0 });
    expect(run.started_at).not.toBeNull();
    expect(run.finished_at).not.toBeNull();
    expect(run.context_snapshot).toMatchObject({ version: 1, brief: "Grow leads" });
    expect(run.result).toMatchObject({
      narrative: "CONSOLIDATED",
      appendix: [
        { agent: "strategy", step_key: "spec:strategy" },
        { agent: "paid_media", step_key: "spec:paid_media" },
        { agent: "crm_automation", step_key: "spec:crm_automation" },
        { agent: "commercial", step_key: "spec:commercial" },
      ],
    });
    // Dependencies' outputs reach the dependent specialist; every specialist sees the context.
    const commercial = h.model.requests.find((r) => agentOf(r) === "commercial")!;
    expect(commercial.user).toContain("NARR-paid_media");
    expect(commercial.user).toContain("Do commercial");
    expect(commercial.user).toContain("CLIENT PROFILE");
    const plan = h.model.requests[0];
    expect(plan.user).toContain("AVAILABLE AGENTS");
    expect(plan.user).toContain("crm_automation");
    expect(plan.user).toContain("DELIVERABLE TYPE");
    const consolidate = h.model.requests.find((r) => agentOf(r) === "director_consolidate")!;
    for (const a of ["strategy", "paid_media", "crm_automation", "commercial"]) expect(consolidate.user).toContain(`NARR-${a}`);
    const review = h.model.requests.find((r) => agentOf(r) === "qa_reviewer")!;
    expect(review.user).toContain("CONSOLIDATED");
  });

  it("pauses as waiting_for_input when the plan has questions, and resumes after answers", async () => {
    let wait: "pending" | "answered" = "pending";
    const h = harness({ replies: { director_plan: okJson({ ...GOOD_PLAN, questions: ["What is the monthly budget?"] }) }, wait: () => wait });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "waiting" });
    expect(h.run()).toMatchObject({ status: "waiting_for_input", questions: ["What is the monthly budget?"] });
    expect(h.layers).toEqual([]);
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "waiting" }); // still no answer: no new calls
    expect(h.order()).toEqual(["director_plan"]);
    h.f.answer("run-1", ["About 5,000 USD"]);
    wait = "answered";
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect(h.order().filter((a) => a === "director_plan")).toHaveLength(1);
    const strategy = h.model.requests.find((r) => agentOf(r) === "strategy")!;
    expect(strategy.user).toContain("CLIENT ANSWERS");
    expect(strategy.user).toContain("About 5,000 USD");
  });

  it("resumes in the same call when the host's wait returns answered", async () => {
    const h = harness({ replies: { director_plan: okJson({ ...GOOD_PLAN, questions: ["Q?"] }) } });
    h.deps.waitForAnswers = async () => {
      h.f.answer("run-1", ["A!"]);
      return "answered";
    };
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
  });

  it("cancels with no_answer when the wait times out", async () => {
    const h = harness({ replies: { director_plan: okJson({ ...GOOD_PLAN, questions: ["Q?"] }) }, wait: () => "timeout" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "cancelled", error_code: "no_answer" });
    expect(h.layers).toEqual([]);
  });

  it("continues instead of cancelling when the wait times out but the answers were saved", async () => {
    const h = harness({ replies: { director_plan: okJson({ ...GOOD_PLAN, questions: ["Q?"] }) } });
    h.deps.waitForAnswers = async () => {
      h.f.answer("run-1", ["Saved, but the wake-up was lost"]);
      return "timeout";
    };
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
  });

  it("fails with invalid_plan after three bad plans and runs no specialist", async () => {
    const bad = okJson({ ...GOOD_PLAN, steps: [step("growth_hacker")] });
    const h = harness({ replies: { director_plan: bad } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "failed", error_code: "invalid_plan" });
    expect(h.layers).toEqual([]);
    expect(h.order()).toEqual(["director_plan", "director_plan", "director_plan"]);
  });

  it("fails the run when a specialist fails finally, keeping completed steps' outputs", async () => {
    const h = harness({ replies: { paid_media: modelError("credits") } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "failed", error_code: "credits" });
    const strategy = [...h.f.steps.values()].find((s) => s.step_key === "spec:strategy")!;
    expect(strategy).toMatchObject({ status: "completed", narrative: "NARR-strategy" });
    expect(h.order()).not.toContain("commercial");
    expect(h.order()).not.toContain("director_consolidate");
  });

  it("asks the host to retry later when a specialist needs another attempt", async () => {
    const h = harness({ replies: { strategy: (_r, n) => (n === 1 ? modelError("timeout") : okJson(spec("strategy"))) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(h.run().status).toBe("running");
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect(h.order().filter((a) => a === "director_plan")).toHaveLength(1);
  });

  it("does one automatic revision on needs_revision and ends needs_revision if QA still disagrees", async () => {
    const h = harness({ replies: { qa_reviewer: okJson(qa("needs_revision")) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "needs_revision", qa_verdict: "needs_revision", revision_count: 1 });
    expect(h.order().filter((a) => a === "director_consolidate")).toHaveLength(2);
    expect(h.order().filter((a) => a === "qa_reviewer")).toHaveLength(2);
    const second = h.model.requests.filter((r) => agentOf(r) === "director_consolidate")[1];
    expect(second.user).toContain("QA-ISSUE-TEXT");
    const keys = [...h.f.steps.values()].map((s) => s.step_key);
    expect(keys).toEqual(expect.arrayContaining(["consolidate", "qa", "consolidate_r1", "qa_r1"]));
  });

  it("completes when the revised deliverable passes QA", async () => {
    const h = harness({ replies: { qa_reviewer: (_r, n) => okJson(qa(n === 1 ? "needs_revision" : "pass")) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "completed", qa_verdict: "pass", revision_count: 1 });
  });

  it("ends blocked on a blocked verdict and never completed", async () => {
    const h = harness({ replies: { qa_reviewer: okJson(qa("blocked")) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "blocked", qa_verdict: "blocked" });
    expect(h.order().filter((a) => a === "qa_reviewer")).toHaveLength(1);
  });

  it("returns retry_later at the next stage when the host asks it to stop", async () => {
    const h = harness();
    let stop = false;
    h.deps.shouldStop = () => stop;
    const original = h.deps.runner.runSpecialists;
    let asked = false;
    h.deps.runner.runSpecialists = async (specs) => {
      if (!asked) stop = asked = true; // the host starts shutting down while the first layer runs
      return original(specs);
    };
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(h.layers).toEqual([["strategy"]]);
    expect(h.run().status).toBe("running");
    stop = false;
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect(h.order().filter((a) => a === "strategy")).toHaveLength(1);
  });

  it("stops between stages when the run was cancelled", async () => {
    const h = harness({
      replies: {
        strategy: () => {
          h.f.cancel("run-1");
          return okJson(spec("strategy"));
        },
      },
    });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("cancelled");
    expect(h.order()).toEqual(["director_plan", "strategy"]);
  });

  it("fails with cost_ceiling when the ceiling is reached mid-run", async () => {
    const h = harness({ run: { cost_ceiling_usd: 0.025 } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "failed", error_code: "cost_ceiling" });
    expect(h.order()).not.toContain("commercial");
    const commercial = [...h.f.steps.values()].find((s) => s.step_key === "spec:commercial")!;
    expect(commercial).toMatchObject({ status: "failed", error_code: "cost_ceiling" });
  });

  it("is idempotent: advancing a completed run changes nothing and calls no model", async () => {
    const h = harness();
    await advanceRun(h.deps, "run-1");
    const calls = h.model.requests.length;
    const before = JSON.stringify(h.run());
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.model.requests.length).toBe(calls);
    expect(JSON.stringify(h.run())).toBe(before);
  });

  it("re-running an interrupted run reuses every completed step without new calls", async () => {
    const h = harness({ replies: { director_consolidate: (_r, n) => (n === 1 ? modelError("upstream") : okJson(report("CONSOLIDATED"))) } });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    const specialistCalls = h.order().filter((a) => !a.startsWith("director") && a !== "qa_reviewer").length;
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.order().filter((a) => !a.startsWith("director") && a !== "qa_reviewer").length).toBe(specialistCalls);
    expect(h.run().status).toBe("completed");
  });
});
