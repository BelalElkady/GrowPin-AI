import { describe, expect, it } from "vitest";
import type { ModelRequest, ModelResult } from "@/lib/ai/openrouter";
import { cannedOutput } from "@/lib/ai/schemas";
import { mergeBriefs } from "@/worker/core/hierarchy";
import { layers } from "@/worker/core/plan";
import { advanceRun } from "@/worker/core/run";
import { executeStep } from "@/worker/core/step";
import type { Deps, RunRow, StepSpec } from "@/worker/core/types";
import { createFakeStore, makeRun, modelError, okJson, scriptedModel } from "./worker-fake-store";

const agentOf = (req: ModelRequest) => /^PROMPT-([a-z0-9_]+)/.exec(req.system)?.[1] ?? "?";
const step = (agent: string, depends_on: string[] = []) => ({ agent, task: `Do ${agent}`, depends_on, rationale: "r" });
const planOf = (steps: ReturnType<typeof step>[], over: object = {}) => ({ ...(cannedOutput("planner") as object), objective: "OBJ", steps, ...over });
// A writer answers with a whole report, a specialist with its part.
const spec = (agent: string) => ({ ...(cannedOutput(/consolidate|combine|signoff/.test(agent) ? "consolidator" : "specialist") as object), narrative: `NARR-${agent}` });
const qa = (verdict: string) => ({
  ...(cannedOutput("qa") as object),
  verdict,
  issues: verdict === "pass" ? [] : [{ severity: "major", location: "x", problem: "QA-ISSUE", fix: "Fix" }],
});

type Reply = ModelResult | ((req: ModelRequest, n: number) => ModelResult);
function harness(o: { run?: Partial<RunRow>; replies?: Record<string, Reply>; wait?: () => "answered" | "timeout" | "pending" } = {}) {
  const f = createFakeStore({ runs: [makeRun({ flow: 2, ...o.run })] });
  const counts: Record<string, number> = {};
  const model = scriptedModel((req) => {
    const a = agentOf(req);
    counts[a] = (counts[a] ?? 0) + 1;
    const r = o.replies?.[a];
    if (r) return typeof r === "function" ? r(req, counts[a]) : r;
    if (a === "director_plan") return okJson(planOf([step("strategy"), step("paid_media", ["strategy"])]));
    if (a === "sales_brief") return okJson(planOf([step("crm_automation")]));
    if (a === "commercial_route") return okJson(planOf([step("marketing"), step("commercial")]));
    if (a === "qa_reviewer") return okJson(qa("pass"));
    return okJson(spec(a));
  });
  const deps: Deps = {
    store: f.store,
    callModel: model.fn,
    runner: { runSpecialists: async (specs: StepSpec[]) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    waitForAnswers: async () => (o.wait ? o.wait() : "pending"),
  };
  return {
    f,
    deps,
    order: () => model.requests.map(agentOf),
    asked: (a: string) => model.requests.filter((r) => agentOf(r) === a).map((r) => r.user as string),
    keys: () => [...f.steps.values()].map((s) => s.step_key),
    step: (k: string) => [...f.steps.values()].find((s) => s.step_key === k)!,
    run: () => f.runs.get("run-1")!,
    plan: () => f.runs.get("run-1")!.plan as unknown as { managers: string[]; steps: { agent: string; by: string; depends_on: string[]; task: string }[]; questions: string[] },
  };
}
const go = (h: ReturnType<typeof harness>) => advanceRun(h.deps, "run-1");

describe("a run with two departments", () => {
  it("is routed without a model, briefed by each manager, combined by each and signed off by the Commercial Director", async () => {
    const h = harness();
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "completed", qa_verdict: "pass" });
    expect(h.keys()).toEqual([
      "plan", "brief:marketing", "brief:sales", "spec:strategy", "spec:crm_automation", "spec:paid_media", "spec:commercial",
      "combine:marketing", "combine:sales", "consolidate", "qa",
    ]);
    expect(h.order()).not.toContain("commercial_route");
    expect(h.step("plan")).toMatchObject({ agent_key: "commercial_route", status: "completed", cost_usd: 0 });
    expect(h.step("consolidate").agent_key).toBe("commercial_signoff");
    expect(h.plan().managers).toEqual(["marketing", "sales"]);
    expect(h.plan().steps.map((s) => [s.agent, s.by])).toEqual([
      ["strategy", "marketing"], ["paid_media", "marketing"], ["crm_automation", "sales"], ["commercial", "commercial"],
    ]);
  });

  it("offers each manager only its own specialists, and names the others it may wait for", async () => {
    const h = harness();
    await go(h);
    const offered = (user: string) => user.split("AVAILABLE AGENTS\n")[1].split("\n")[0];
    expect(offered(h.asked("director_plan")[0])).toBe("strategy, paid_media");
    expect(offered(h.asked("sales_brief")[0])).toBe("crm_automation");
    expect(h.asked("sales_brief")[0].split("IN OTHER DEPARTMENTS\n")[1].split("\n")[0]).toBe("strategy, paid_media");
  });

  it("gives each manager its own specialists' work, and the Director the parts and the consultant's check", async () => {
    const h = harness();
    await go(h);
    const marketing = h.asked("director_consolidate")[0];
    expect(marketing).toContain("NARR-strategy");
    expect(marketing).not.toContain("NARR-crm_automation");
    const final = h.asked("commercial_signoff")[0];
    for (const x of ["NARR-director_consolidate", "NARR-sales_combine", "NARR-commercial"]) expect(final).toContain(x);
    expect(final).not.toContain("NARR-strategy");
    expect(h.asked("qa_reviewer")[0]).toContain("NARR-commercial_signoff");
  });

  it("the consultant works last, from everyone's work", async () => {
    const h = harness();
    await go(h);
    const seen = h.asked("commercial")[0];
    for (const a of ["strategy", "paid_media", "crm_automation"]) expect(seen).toContain(`NARR-${a}`);
  });

  it("points the appendix at the departments' parts, then the specialists", async () => {
    const h = harness();
    await go(h);
    expect((h.run().result as { appendix: { step_key: string }[] }).appendix.map((a) => a.step_key)).toEqual([
      "combine:marketing", "combine:sales", "spec:strategy", "spec:paid_media", "spec:crm_automation", "spec:commercial",
    ]);
  });

  it("is revised by the Commercial Director", async () => {
    const h = harness({ replies: { qa_reviewer: (_r, n) => okJson(qa(n === 1 ? "needs_revision" : "pass")) } });
    await go(h);
    expect(h.run()).toMatchObject({ status: "completed", revision_count: 1 });
    expect(h.step("consolidate_r1").agent_key).toBe("commercial_signoff");
    expect(h.asked("commercial_signoff")[1]).toContain("QA-ISSUE");
    expect(h.asked("director_consolidate")).toHaveLength(1);
  });

  it("drops a brief's step for an agent of another department", async () => {
    const h = harness({ replies: { sales_brief: okJson(planOf([step("crm_automation"), step("strategy")])) } });
    await go(h);
    expect(h.plan().steps.filter((s) => s.agent === "strategy")).toHaveLength(1);
    expect(h.run().status).toBe("completed");
  });

  it("lets a specialist wait for another department's", async () => {
    const h = harness({ replies: { sales_brief: okJson(planOf([step("crm_automation", ["strategy"])])) } });
    await go(h);
    expect(h.asked("crm_automation")[0]).toContain("NARR-strategy");
  });
});

describe("a run with one department", () => {
  it("has no sign-off: the manager's report is the final one, and the manager revises it", async () => {
    const h = harness({ run: { type_key: "paid_ads" }, replies: {
      director_plan: okJson(planOf([step("paid_media"), step("creative")])),
      qa_reviewer: (_r, n) => okJson(qa(n === 1 ? "needs_revision" : "pass")),
    } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.keys()).toEqual(["plan", "brief:marketing", "spec:paid_media", "spec:creative", "consolidate", "qa", "consolidate_r1", "qa_r1"]);
    expect(h.step("consolidate").agent_key).toBe("director_consolidate");
    expect(h.step("consolidate_r1").agent_key).toBe("director_consolidate");
    expect(h.order()).not.toContain("commercial_signoff");
  });
});

describe("routing by the Commercial Director", () => {
  it("reads a go-to-market brief first and passes its direction on", async () => {
    const h = harness({ run: { type_key: "go_to_market", brief: "THE-BRIEF" }, replies: {
      commercial_route: okJson(planOf([{ ...step("marketing"), task: "DIRECTION-M" }, step("sales"), { ...step("commercial"), task: "CHECK-THE-MARGIN" }])),
      director_plan: okJson(planOf([step("strategy"), step("paid_media"), step("content_social")])),
      sales_brief: okJson(planOf([step("sales_planner")])),
    } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.order()[0]).toBe("commercial_route");
    expect(h.asked("commercial_route")[0]).toContain("THE-BRIEF");
    expect(h.asked("commercial_route")[0].split("AVAILABLE AGENTS\n")[1].split("\n")[0]).toBe("marketing, sales, bizdev, commercial");
    // Business development can always be brought in: the Director may leave it out.
    expect(h.plan().managers).toEqual(["marketing", "sales"]);
    expect(h.asked("director_plan")[0]).toContain("DIRECTION-M");
    expect(h.plan().steps.find((s) => s.agent === "commercial")!.task).toBe("CHECK-THE-MARGIN");
    expect(h.asked("commercial_signoff")[0]).toContain("NARR-commercial");
  });

  it("a go-to-market plan always has sales in it: a route without it is asked for again", async () => {
    const h = harness({ run: { type_key: "go_to_market" }, replies: { commercial_route: okJson(planOf([step("marketing"), step("commercial")])) } });
    expect(await go(h)).toEqual({ state: "retry_later" });
    expect(h.keys()).toEqual(["plan"]);
  });

  it("brings in only the departments a custom brief needs, from the project's team", async () => {
    const h = harness({ run: { type_key: "custom", team: ["commercial", "seo", "b2b_sales"] }, replies: {
      commercial_route: okJson(planOf([step("sales"), step("bizdev")])),
      sales_brief: okJson(planOf([step("b2b_sales"), step("crm_automation")])),
      bizdev_brief: okJson(planOf([])),
    } });
    await go(h);
    expect(h.plan()).toMatchObject({ managers: ["sales", "bizdev"], handsOn: ["sales", "bizdev"], steps: [{ agent: "b2b_sales", by: "sales" }] });
    expect(h.order()).not.toContain("director_plan");
    expect(h.run().status).toBe("completed");
  });

  it("the consultant alone reports to the Commercial Director, who writes the report", async () => {
    const h = harness({ run: { type_key: "custom" }, replies: { commercial_route: okJson(planOf([step("commercial")])) } });
    await go(h);
    expect(h.keys()).toEqual(["plan", "spec:commercial", "consolidate", "qa"]);
    expect(h.step("consolidate").agent_key).toBe("commercial_signoff");
    expect(h.run().status).toBe("completed");
  });

  it("fails after three routes that name no department", async () => {
    const h = harness({ run: { type_key: "custom" }, replies: { commercial_route: okJson(planOf([step("growth")])) } });
    await go(h);
    await go(h);
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.run()).toMatchObject({ status: "failed", error_code: "invalid_plan" });
  });
});

describe("questions", () => {
  it("are merged and asked once, before any specialist works", async () => {
    let wait: "pending" | "answered" = "pending";
    const h = harness({ wait: () => wait, replies: {
      director_plan: okJson(planOf([step("strategy"), step("paid_media")], { questions: ["Budget?", "Target?"] })),
      sales_brief: okJson(planOf([step("crm_automation")], { questions: ["budget? ", "Team size?"] })),
    } });
    expect(await go(h)).toEqual({ state: "waiting" });
    expect(h.run()).toMatchObject({ status: "waiting_for_input", questions: ["Budget?", "Target?", "Team size?"] });
    expect(h.keys()).toEqual(["plan", "brief:marketing", "brief:sales"]);
    h.f.answer("run-1", ["5,000", "100", "3"]);
    wait = "answered";
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.asked("director_plan")).toHaveLength(1);
    expect(h.asked("sales_combine")[0]).toContain("Q: Team size?\nA: 3");
  });
});

describe("interruptions", () => {
  it("a brief that fails for now is asked again alone", async () => {
    const h = harness({ replies: { sales_brief: (_r, n) => (n === 1 ? modelError("timeout") : okJson(planOf([step("crm_automation")]))) } });
    expect(await go(h)).toEqual({ state: "retry_later" });
    expect(h.run().plan).toBeNull();
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.asked("director_plan")).toHaveLength(1);
    expect(h.asked("sales_brief")).toHaveLength(2);
  });

  it("a department report that fails for now is written again alone", async () => {
    const h = harness({ replies: { sales_combine: (_r, n) => (n === 1 ? modelError("timeout") : okJson(spec("sales_combine"))) } });
    expect(await go(h)).toEqual({ state: "retry_later" });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.asked("director_consolidate")).toHaveLength(1);
    expect(h.asked("commercial_signoff")).toHaveLength(1);
  });

  it("a run that began with one Director finishes that way, even when it is marked as new", async () => {
    const plan = planOf([step("strategy")]);
    const h = harness({ run: { status: "running", plan: plan as unknown as RunRow["plan"] } });
    await go(h);
    expect(h.keys()).toEqual(["spec:strategy", "consolidate", "qa"]);
    expect(h.step("consolidate").agent_key).toBe("director_consolidate");
  });

  it("a run from before keeps one Director for everything", async () => {
    const h = harness({ run: { flow: 1 }, replies: { director_plan: okJson(planOf([step("strategy"), step("paid_media"), step("crm_automation"), step("commercial")])) } });
    await go(h);
    expect(h.keys()).toEqual(["plan", "spec:strategy", "spec:paid_media", "spec:crm_automation", "spec:commercial", "consolidate", "qa"]);
    expect(h.plan().managers).toBeUndefined();
  });
});

describe("mergeBriefs", () => {
  const route = planOf([step("marketing"), step("sales")], { objective: "ROUTE" }) as Parameters<typeof mergeBriefs>[0];
  const brief = (manager: "marketing" | "sales", steps: ReturnType<typeof step>[], over = {}) => ({ manager, plan: planOf(steps, over) as Parameters<typeof mergeBriefs>[0] });

  it("breaks a circle between two departments, keeping each department's own order", () => {
    const p = mergeBriefs(route, [
      brief("marketing", [step("strategy", ["b2b_sales"]), step("seo", ["strategy"])]),
      brief("sales", [step("b2b_sales", ["seo"])]),
    ], null);
    expect(layers(p.steps).flat()).toHaveLength(3);
    expect(p.steps.find((s) => s.agent === "seo")!.depends_on).toEqual(["strategy"]);
  });

  it("drops a wait for someone who is not in the run", () => {
    const p = mergeBriefs(route, [brief("marketing", [step("strategy")]), brief("sales", [step("b2b_sales", ["seo"])])], null);
    expect(p.steps[1].depends_on).toEqual([]);
  });

  it("asks at most ten questions, taking turns between the departments, and keeps the rest as gaps", () => {
    const many = (l: string) => Array.from({ length: 9 }, (_, i) => `${l}${i}?`);
    const p = mergeBriefs(route, [brief("marketing", [step("strategy")], { questions: many("M") }), brief("sales", [step("b2b_sales")], { questions: many("S") })], null);
    expect(p.questions).toHaveLength(10);
    expect(p.questions.filter((q) => q.startsWith("S"))).toHaveLength(5);
    expect(p.gaps).toContain("S8?");
  });
});

describe("specialists who join when they are on the team", () => {
  const offered = (text: string) => text.split("AVAILABLE AGENTS\n")[1].split("\n")[0];
  const plans = { sales_brief: okJson(planOf([step("sales_planner"), step("b2b_sales", ["sales_planner"]), step("crm_automation")])) };

  it("join the core ones, and the manager alone writes the report", async () => {
    const h = harness({ run: { type_key: "sales_plan" }, replies: plans });
    expect(await go(h)).toEqual({ state: "done" });
    expect(offered(h.asked("sales_brief")[0])).toBe("sales_planner, b2b_sales, crm_automation");
    expect(h.keys()).toEqual(["plan", "brief:sales", "spec:sales_planner", "spec:crm_automation", "spec:b2b_sales", "spec:commercial", "consolidate", "qa"]);
    expect(h.step("consolidate").agent_key).toBe("sales_combine");
  });

  it("stay out when they are not on the team", async () => {
    const h = harness({ run: { type_key: "sales_plan", team: ["commercial", "sales_planner"] }, replies: plans });
    await go(h);
    expect(offered(h.asked("sales_brief")[0])).toBe("sales_planner");
    expect(h.plan().steps.map((s) => s.agent)).toEqual(["sales_planner", "commercial"]);
    expect(h.run().status).toBe("completed");
  });

  it("are not left out without a reason", async () => {
    const h = harness({ run: { type_key: "sales_plan" }, replies: { sales_brief: okJson(planOf([step("sales_planner")])) } });
    expect(await go(h)).toEqual({ state: "retry_later" });
    const reasons = { omissions: ["b2b_sales", "crm_automation"].map((agent) => ({ agent, reason: "Not this time" })) };
    const ok = harness({ run: { type_key: "sales_plan" }, replies: { sales_brief: okJson(planOf([step("sales_planner")], reasons)) } });
    expect(await go(ok)).toEqual({ state: "done" });
  });

  it("bring their own department: a business development plan is led by its manager, with sales beside it", async () => {
    const h = harness({ run: { type_key: "business_development" }, replies: {
      bizdev_brief: okJson(planOf([])),
      sales_brief: okJson(planOf([step("b2b_sales"), step("sales_planner")])),
    } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.plan().managers).toEqual(["sales", "bizdev"]);
    expect(h.asked("bizdev_combine")[0]).toContain("NARR-commercial");
    expect(h.keys()).toContain("combine:bizdev");
    expect(h.step("consolidate").agent_key).toBe("commercial_signoff");
  });
});

describe("managers who do work of their own", () => {
  const OWN = "YOUR OWN WORK IN THIS RUN";
  const noSteps = okJson(planOf([]));

  it("write it from the consultant's work, beside other departments", async () => {
    const h = harness({ run: { type_key: "go_to_market" }, replies: {
      commercial_route: okJson(planOf([step("marketing"), step("sales"), step("bizdev"), step("commercial")])),
      director_plan: okJson(planOf([step("strategy"), step("paid_media"), step("content_social")])),
      sales_brief: okJson(planOf([step("sales_planner")])),
      bizdev_brief: noSteps,
    } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    for (const a of ["sales_combine", "bizdev_combine"]) {
      expect(h.asked(a)[0]).toContain(OWN);
      expect(h.asked(a)[0]).toContain("NARR-commercial");
    }
    expect(h.asked("sales_combine")[0]).toContain("NARR-sales_planner");
    expect(h.asked("bizdev_combine")[0]).not.toContain("SPECIALIST OUTPUTS");
    // Marketing only leads.
    expect(h.asked("director_consolidate")[0]).not.toContain(OWN);
    expect(h.asked("director_consolidate")[0]).not.toContain("NARR-commercial");
    expect(h.asked("commercial_signoff")[0]).toContain("NARR-bizdev_combine");
  });

  it("a business development plan needs no specialist but the consultant", async () => {
    const h = harness({ run: { type_key: "business_development", team: ["commercial", "seo"] }, replies: { bizdev_brief: noSteps } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.keys()).toEqual(["plan", "brief:bizdev", "spec:commercial", "consolidate", "qa"]);
    expect(h.step("consolidate").agent_key).toBe("bizdev_combine");
    expect(h.asked("bizdev_combine")[0]).toContain(OWN);
    expect(h.asked("bizdev_combine")[0]).toContain("NARR-commercial");
    expect(h.asked("bizdev_brief")[0].split("AVAILABLE AGENTS\n")[1].split("\n")[0]).toBe("none");
  });

  it("a sales kit is the Sales Manager's, not a custom brief for everyone", async () => {
    const h = harness({ run: { type_key: "sales_enablement", team: ["commercial", "seo"] }, replies: { sales_brief: noSteps } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.keys()).toEqual(["plan", "brief:sales", "consolidate", "qa"]);
    expect(h.order()).not.toContain("commercial_route");
    expect(h.run().status).toBe("completed");
  });

  it("a plan with no steps is still refused from a manager who has specialists", async () => {
    const h = harness({ replies: { sales_brief: noSteps } });
    expect(await go(h)).toEqual({ state: "retry_later" });
  });

  it("asks again when their part comes back as words only", async () => {
    const words = okJson({ ...spec("bizdev_combine"), data: { ...(spec("bizdev_combine") as { data?: object }).data, metrics: [], charts: [], roadmap: [], calendar: [] } });
    const h = harness({ run: { type_key: "business_development" }, replies: {
      bizdev_brief: noSteps,
      sales_brief: okJson(planOf([step("b2b_sales"), step("sales_planner")])),
      bizdev_combine: (_r, n) => (n === 1 ? words : okJson(spec("bizdev_combine"))),
    } });
    expect(await go(h)).toEqual({ state: "retry_later" });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.asked("bizdev_combine")).toHaveLength(2);
  });

  it("a run planned before this finishes with its own agents and the old rules", async () => {
    const plan = { ...planOf([]), managers: ["sales", "bizdev"], steps: [{ ...step("b2b_sales"), by: "sales" }, { ...step("partnerships"), by: "bizdev" }, { ...step("commercial", ["b2b_sales", "partnerships"]), by: "commercial" }] };
    const h = harness({ run: { status: "running", type_key: "business_development", plan: plan as unknown as RunRow["plan"] } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.keys()).toContain("spec:partnerships");
    expect(h.asked("bizdev_combine")[0]).toContain("NARR-partnerships");
    expect(h.asked("bizdev_combine")[0]).not.toContain(OWN);
  });

  it("a waiting run that asked for a retired agent is planned without it", async () => {
    const h = harness({ run: { requested_agents: ["partnerships", "sales_enablement"] } });
    expect(await go(h)).toEqual({ state: "done" });
    expect(h.plan().steps.map((s) => s.agent)).toEqual(["strategy", "paid_media", "crm_automation", "commercial"]);
  });
});
