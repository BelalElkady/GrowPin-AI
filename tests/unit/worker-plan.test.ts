import { describe, expect, it } from "vitest";
import { allowedAgents, layers, restrictPlan, validatePlan, type PlanInput } from "@/worker/core/plan";
import { SPECIALISTS } from "./worker-fake-store";

const step = (agent: string, depends_on: string[] = []) => ({ agent, task: `Do ${agent}`, depends_on, rationale: "r" });
const plan = (steps: ReturnType<typeof step>[], omissions: { agent: string; reason: string }[] = []): PlanInput => ({
  objective: "o",
  gaps: [],
  assumptions: [],
  questions: [],
  steps,
  omissions,
});
const core = ["strategy", "paid_media", "crm_automation", "commercial"];
const opts = { specialists: SPECIALISTS, core, requested: [] as string[] };
const good = [step("strategy"), step("paid_media", ["strategy"]), step("crm_automation", ["strategy"]), step("commercial", ["paid_media", "crm_automation"])];

describe("validatePlan", () => {
  it("accepts a valid plan and layers independent agents together", () => {
    const r = validatePlan(plan(good), opts);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(layers(r.steps).map((l) => l.map((s) => s.agent).sort())).toEqual([
      ["strategy"],
      ["crm_automation", "paid_media"],
      ["commercial"],
    ]);
  });

  it.each([
    ["an unknown agent", plan([...good, step("growth_hacker")]), "growth_hacker"],
    ["qa_reviewer as a step", plan([...good, step("qa_reviewer")]), "qa_reviewer"],
    ["a duplicate agent", plan([...good, step("strategy")]), "strategy"],
    ["a dependency on an agent not in the plan", plan([...good.slice(0, 3), step("commercial", ["seo"])]), "seo"],
    ["a cycle", plan([step("strategy", ["commercial"]), step("paid_media"), step("crm_automation"), step("commercial", ["strategy"])]), "cycle"],
    ["a missing core agent with no omission", plan(good.slice(0, 3)), "commercial"],
    ["a requested agent omitted with an empty reason", plan(good, [{ agent: "seo", reason: "  " }]), "seo"],
    ["empty steps", plan([], core.map((agent) => ({ agent, reason: "not needed" }))), "no steps"],
  ])("rejects %s", (_name, p, mention) => {
    const r = validatePlan(p, { ...opts, requested: ["seo"].filter(() => _name.includes("requested")) });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reasons.join(" ")).toContain(mention);
  });

  it("rejects a plan with more than 10 questions or an over-long task", () => {
    const many = { ...plan(good), questions: Array.from({ length: 11 }, (_, i) => `Q${i}?`) };
    expect(validatePlan(many, opts)).toMatchObject({ ok: false });
    const long = plan([...good.slice(0, 3), { ...step("commercial", ["paid_media"]), task: "t".repeat(4001) }]);
    expect(validatePlan(long, opts)).toMatchObject({ ok: false });
    const longQ = { ...plan(good), questions: ["q".repeat(1001)] };
    expect(validatePlan(longQ, opts)).toMatchObject({ ok: false });
  });

  it("accepts a core agent that is omitted with a reason", () => {
    const r = validatePlan(plan(good.slice(0, 3), [{ agent: "commercial", reason: "The client has no sales team yet" }]), opts);
    expect(r.ok).toBe(true);
  });

  it("requires a requested agent like a core agent", () => {
    expect(validatePlan(plan(good), { ...opts, requested: ["seo"] }).ok).toBe(false);
    expect(validatePlan(plan([...good, step("seo")]), { ...opts, requested: ["seo"] }).ok).toBe(true);
  });

  it("rejects an inactive specialist", () => {
    const r = validatePlan(plan([...good, step("cro")]), { ...opts, specialists: SPECIALISTS.filter((s) => s !== "cro") });
    expect(r.ok).toBe(false);
  });
});

describe("layers", () => {
  it("puts every step in exactly one layer after all its dependencies", () => {
    const ls = layers(good);
    const seen = new Set<string>();
    for (const l of ls) {
      for (const s of l) for (const d of s.depends_on) expect(seen.has(d)).toBe(true);
      for (const s of l) seen.add(s.agent);
    }
    expect(seen.size).toBe(good.length);
  });
});

describe("restrictPlan", () => {
  it("drops agents outside the allowed set and the dependencies on them", () => {
    const wide = plan([step("strategy"), step("seo"), step("paid_media", ["strategy", "seo"]), step("creative", ["seo"])]);
    const r = restrictPlan(wide, ["strategy", "paid_media"]);
    expect(r.steps.map((s) => s.agent)).toEqual(["strategy", "paid_media"]);
    expect(r.steps[1].depends_on).toEqual(["strategy"]);
  });

  it("keeps the whole plan when nothing is restricted or everything is allowed", () => {
    const p = plan(good);
    expect(restrictPlan(p, undefined)).toEqual(p);
    expect(restrictPlan(p, core)).toEqual(p);
  });

  it("an agent the Director added outside the allowed set is left out of the plan that runs", () => {
    const p = plan([...good, step("seo")]);
    const r = validatePlan(restrictPlan(p, core), opts);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.steps.map((x) => x.agent)).not.toContain("seo");
  });

  it("still requires the allowed core agents to be planned or explained", () => {
    const p = restrictPlan(plan([step("strategy"), step("seo")]), core);
    const r = validatePlan(p, opts);
    expect(r.ok).toBe(false);
  });
});

describe("allowedAgents", () => {
  it("a deliverable with core agents runs those plus the ones the user asked for", () => {
    expect(allowedAgents(core, ["seo"], SPECIALISTS).sort()).toEqual([...core, "seo"].sort());
  });
  it("never offers an agent that is not an active specialist", () => {
    expect(allowedAgents(["strategy", "ghost"], ["phantom"], SPECIALISTS)).toEqual(["strategy"]);
  });
  it("a deliverable without core agents (custom) lets the Director choose among all specialists", () => {
    expect(allowedAgents([], ["seo"], SPECIALISTS).sort()).toEqual([...SPECIALISTS].sort());
  });
});
