import { describe, expect, it } from "vitest";
import { fullTeam, officeOf, startsFromBreak, walksBetween, type Office, type OfficeRun } from "@/lib/runs/office";

const step = (stepKey: string, status = "completed") => ({ stepKey, status });
const plan = {
  managers: ["marketing", "sales"],
  steps: [
    { agent: "strategy", depends_on: [], by: "marketing" },
    { agent: "paid_media", depends_on: ["strategy"], by: "marketing" },
    { agent: "b2b_sales", depends_on: [], by: "sales" },
    { agent: "commercial", depends_on: ["strategy", "paid_media", "b2b_sales"] },
  ],
};
const run = (steps: OfficeRun["steps"], o: Partial<OfficeRun> = {}): OfficeRun => ({ flow: 2, status: "running", plan, steps, hasReport: false, ...o });
const who = (o: Office, id: string) => o.people.find((p) => p.id === id)!;
const moods = (o: Office) => Object.fromEntries(o.people.map((p) => [p.id, `${p.mood}@${p.place}`]));
const briefed = [step("plan"), step("brief:marketing"), step("brief:sales")];

describe("fullTeam", () => {
  it("is everyone when the project has the full team", () => {
    expect(fullTeam(null)).toHaveLength(16);
    expect(new Set(fullTeam(null)).size).toBe(16);
  });
  it("has the managers whose people are on the team, and those who work themselves", () => {
    expect(fullTeam(["commercial", "seo"])).toEqual(["commercial_director", "commercial", "marketing_manager", "seo", "sales_manager", "bizdev_manager", "quality_reviewer"]);
  });
});

describe("officeOf", () => {
  it("has the whole team on a break when nothing runs", () => {
    const o = officeOf(null, null);
    expect(o.people).toHaveLength(16);
    expect(o.people.every((p) => p.mood === "break" && p.place === "break" && p.node === null)).toBe(true);
    expect(o).toMatchObject({ active: false, report: false, handovers: [] });
  });

  it("calls only the Director back while a run is queued or being directed", () => {
    for (const steps of [[], [step("plan", "queued")]]) {
      const o = officeOf(run(steps, { plan: null, status: "queued" }), null);
      expect(o.people.filter((p) => p.place !== "break").map((p) => p.id)).toEqual(["commercial_director"]);
    }
    expect(who(officeOf(run([step("plan", "running")], { plan: null }), null), "commercial_director")).toEqual({ id: "commercial_director", mood: "working", place: "desk", node: "plan" });
  });

  it("shows each step's own state, and leaves people outside the run on their break", () => {
    const o = officeOf(run([...briefed, step("spec:strategy", "running"), step("spec:b2b_sales", "queued")]), null);
    expect(moods(o)).toMatchObject({
      strategy: "working@desk",
      b2b_sales: "briefed@desk",
      paid_media: "ready@desk",
      commercial: "ready@desk",
      marketing_manager: "ready@desk",
      commercial_director: "ready@desk",
      quality_reviewer: "ready@desk",
      seo: "break@break",
      bizdev_manager: "break@break",
    });
    expect(who(o, "seo").node).toBeNull();
    expect(who(o, "paid_media").node).toBe("spec:paid_media");
  });

  it("sends people on a break once all their work is done", () => {
    const o = officeOf(run([...briefed, step("spec:strategy"), step("spec:paid_media", "running")]), null);
    expect(who(o, "strategy")).toEqual({ id: "strategy", mood: "done", place: "break", node: "spec:strategy" });
  });

  it("keeps the Director and the managers at their desks until the plan exists", () => {
    const o = officeOf(run([step("plan"), step("brief:marketing"), step("brief:sales", "running")], { plan: null }), null);
    expect(moods(o)).toMatchObject({ commercial_director: "ready@desk", marketing_manager: "ready@desk", sales_manager: "working@desk", strategy: "break@break" });
  });

  it("keeps a failed person at the desk, and nobody waits for work that will not come", () => {
    const o = officeOf(run([...briefed, step("spec:strategy", "failed"), step("spec:paid_media", "blocked")], { status: "failed" }), null);
    expect(who(o, "strategy")).toMatchObject({ mood: "failed", place: "desk", node: "spec:strategy" });
    expect(who(o, "paid_media")).toMatchObject({ mood: "stopped", place: "break" });
    // Not created when the run stopped.
    expect(who(o, "b2b_sales")).toMatchObject({ mood: "stopped", place: "break" });
    expect(o.active).toBe(false);
    expect(officeOf(run([...briefed, step("spec:strategy", "incomplete")]), null).people.find((p) => p.id === "strategy")!.mood).toBe("failed");
  });

  it("stops everyone when the run is cancelled", () => {
    const o = officeOf(run([step("plan"), step("brief:marketing", "cancelled")], { status: "cancelled" }), null);
    expect(o.people.some((p) => ["ready", "working", "briefed"].includes(p.mood))).toBe(false);
    expect(o.people.every((p) => p.place === "break")).toBe(true);
  });

  it("has the Director, or the only manager, ask the questions while the others wait on a break", () => {
    const two = officeOf(run(briefed, { status: "waiting_for_input" }), null);
    expect(two.people.filter((p) => p.place !== "break")).toEqual([{ id: "commercial_director", mood: "asking", place: "front", node: "plan" }]);
    const one = officeOf(run([step("plan"), step("brief:sales")], { status: "waiting_for_input", plan: null }), null);
    expect(one.people.filter((p) => p.mood === "asking").map((p) => p.id)).toEqual(["sales_manager"]);
    const old = officeOf(run([step("plan")], { status: "waiting_for_input", plan: null, flow: 1 }), null);
    expect(old.people.filter((p) => p.mood === "asking").map((p) => p.id)).toEqual(["marketing_manager"]);
  });

  it("has a manager without specialists wait for the consultant and then write its part", () => {
    const own = { managers: ["marketing", "bizdev"], handsOn: ["bizdev"], steps: [{ agent: "seo", depends_on: [], by: "marketing" }, { agent: "commercial", depends_on: ["seo"], by: "commercial" }] };
    const start = [step("plan"), step("brief:marketing"), step("brief:bizdev"), step("spec:seo")];
    const before = officeOf(run([...start, step("spec:commercial", "running")], { plan: own }), null);
    expect(who(before, "bizdev_manager")).toMatchObject({ mood: "ready", place: "desk" });
    const after = officeOf(run([...start, step("spec:commercial"), step("combine:bizdev", "running")], { plan: own }), null);
    expect(who(after, "bizdev_manager")).toMatchObject({ mood: "working", node: "combine:bizdev" });
    expect(walksBetween(before, after)).toEqual([{ key: "spec:commercial>combine:bizdev", who: "commercial", to: "bizdev_manager", fetch: false }]);
  });

  it("gives an older run's Partnerships and Sales Enablement work to their managers", () => {
    const old = { managers: ["sales", "bizdev"], steps: [{ agent: "sales_enablement", depends_on: [], by: "sales" }, { agent: "partnerships", depends_on: [], by: "bizdev" }] };
    const o = officeOf(run([step("plan"), step("brief:sales"), step("brief:bizdev"), step("spec:sales_enablement"), step("spec:partnerships", "running")], { plan: old }), null);
    expect(who(o, "bizdev_manager")).toMatchObject({ mood: "working", node: "spec:partnerships" });
    expect(o.people).toHaveLength(16);
  });

  it("lets the only manager write the final report", () => {
    const one = { managers: ["marketing"], steps: [{ agent: "seo", depends_on: [], by: "marketing" }] };
    const o = officeOf(run([step("plan"), step("brief:marketing"), step("spec:seo"), step("consolidate", "running")], { plan: one }), null);
    expect(who(o, "marketing_manager")).toMatchObject({ mood: "working", node: "consolidate" });
    expect(who(o, "commercial_director").mood).toBe("done");
  });

  it("uses the same people as the diagram for a calendar and for a run from before managers", () => {
    const cal = { steps: [{ agent: "content_social", depends_on: [] }], review: false };
    const o = officeOf(run([step("plan"), step("check:account"), step("spec:content_social"), step("cal:1"), step("cal:2", "running")], { plan: cal, flow: 1 }), null);
    expect(who(o, "content_social")).toMatchObject({ mood: "working", node: "calendar" });
    expect(moods(o)).toMatchObject({ marketing_manager: "ready@desk", commercial_director: "break@break", quality_reviewer: "break@break" });
  });

  it("has the content specialist read a plan's accounts, or the Marketing Manager when there is none", () => {
    const steps = [step("plan"), step("check:instagram", "running"), step("check:facebook")];
    expect(who(officeOf(run(steps, { plan: null }), null), "content_social")).toMatchObject({ mood: "working", node: "check:instagram" });
    const small = officeOf(run(steps, { plan: null }), ["commercial", "seo"]);
    expect(who(small, "marketing_manager")).toMatchObject({ mood: "working", node: "check:instagram" });
    expect(small.people.map((p) => p.id)).not.toContain("content_social");
  });

  it("hands what the accounts showed to the Marketing Manager", () => {
    const o = officeOf(run([step("plan"), step("check:instagram"), step("brief:marketing", "running"), step("brief:sales", "running")], { plan: null }), null);
    expect(o.handovers).toContainEqual({ key: "check:instagram>brief:marketing", who: "content_social", to: "marketing_manager", fetch: false });
  });

  it("puts the report on the board when the run has finished", () => {
    const steps = [...briefed, ...["strategy", "paid_media", "b2b_sales", "commercial"].map((a) => step(`spec:${a}`)), step("combine:marketing"), step("combine:sales"), step("consolidate"), step("qa")];
    const o = officeOf(run(steps, { status: "completed", hasReport: true }), null);
    expect(o.report).toBe(true);
    expect(o.handovers).toContainEqual({ key: "report", who: "commercial_director", to: "board", fetch: false });
    expect(o.people.every((p) => p.place === "break")).toBe(true);
    expect(who(o, "seo").mood).toBe("break");
  });

  it("includes an agent that nobody planned a desk for, and one who has left the team", () => {
    const odd = { managers: ["marketing"], steps: [{ agent: "influencers", depends_on: [], by: "marketing" }, { agent: "seo", depends_on: [], by: "marketing" }] };
    const o = officeOf(run([step("plan"), step("spec:influencers", "running")], { plan: odd }), ["commercial"]);
    expect(who(o, "influencers").mood).toBe("working");
    expect(who(o, "seo").mood).toBe("ready");
  });
});

describe("walksBetween", () => {
  const at = (steps: OfficeRun["steps"], o: Partial<OfficeRun> = {}) => officeOf(run(steps, o), null);

  it("sends specialists to their manager for the brief", () => {
    const a = at([step("plan"), step("brief:marketing", "running"), step("brief:sales")]);
    const b = at(briefed);
    expect(walksBetween(a, b)).toEqual([{ key: "brief:marketing>spec:strategy", who: "strategy", to: "marketing_manager", fetch: true }]);
  });

  it("sends finished work to whoever uses it next, once", () => {
    const a = at([...briefed, step("spec:strategy", "running")]);
    const b = at([...briefed, step("spec:strategy")]);
    expect(walksBetween(a, b)).toEqual([{ key: "spec:strategy>spec:paid_media", who: "strategy", to: "paid_media", fetch: false }]);
    expect(walksBetween(b, b)).toEqual([]);
  });

  it("sends the report back to its writer when a revision is asked for", () => {
    const before = [...briefed, ...["strategy", "paid_media", "b2b_sales", "commercial"].map((a) => step(`spec:${a}`)), step("combine:marketing"), step("combine:sales"), step("consolidate"), step("qa")];
    const w = walksBetween(at(before), at([...before, step("consolidate_r1", "queued")]));
    expect(w).toEqual([{ key: "qa>consolidate_r1", who: "quality_reviewer", to: "commercial_director", fetch: false }]);
  });

  it("hands over again after a re-run", () => {
    const done = at([...briefed, step("spec:strategy")]);
    const again = at([...briefed, step("spec:strategy", "queued")]);
    expect(walksBetween(done, again)).toEqual([]);
    expect(walksBetween(again, done)).toHaveLength(1);
  });

  it("never sends anyone to themselves", () => {
    const one = { managers: ["marketing"], steps: [{ agent: "seo", depends_on: [], by: "marketing" }] };
    const o = officeOf(run([step("plan"), step("brief:marketing"), step("spec:seo"), step("consolidate"), step("qa"), step("consolidate_r1")], { plan: one }), null);
    expect(o.handovers.every((h) => h.who !== h.to)).toBe(true);
  });
});

describe("startsFromBreak", () => {
  it("lets people walk in only when nothing is done yet", () => {
    expect(startsFromBreak(officeOf(run([step("plan", "running")], { plan: null }), null))).toBe(true);
    expect(startsFromBreak(officeOf(run(briefed), null))).toBe(false);
    expect(startsFromBreak(officeOf(null, null))).toBe(false);
  });
});
