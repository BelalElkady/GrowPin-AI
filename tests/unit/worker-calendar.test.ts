import { describe, expect, it } from "vitest";
import type { ModelRequest, ModelResult } from "@/lib/ai/openrouter";
import { cannedOutput } from "@/lib/ai/schemas";
import { advanceRun } from "@/worker/core/run";
import { executeStep } from "@/worker/core/step";
import type { Deps, RunRow, StepSpec } from "@/worker/core/types";
import { createFakeStore, makeRun, modelError, okJson, scriptedModel } from "./worker-fake-store";

const agentOf = (req: ModelRequest) => /^PROMPT-([a-z0-9_]+)/.exec(req.system)?.[1] ?? "?";
const step = (agent: string) => ({ agent, task: `Do ${agent}`, depends_on: [], rationale: "r" });
const PLAN = { ...(cannedOutput("planner") as object), steps: [step("content_social"), step("creative")] };
const plan = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ date: `2027-01-${String(2 + i * 2).padStart(2, "0")}`, channel: "Instagram & Facebook + LinkedIn", format: "Reel", topic: `Topic ${i + 1}` }));
const specialist = (agent: string, calendar: unknown[]) => {
  const base = cannedOutput("specialist") as { data: object };
  return { narrative: `NARR-${agent}`, data: { ...base.data, calendar } };
};
const FAKE = (cannedOutput("calendar") as { posts: object[] }).posts[0] as Record<string, unknown>;

// The writer answers the posts it was asked for.
const asked = (req: ModelRequest) =>
  JSON.parse(/POSTS TO WRITE \(JSON\)\n(\[[^\n]*\])/.exec(req.user)![1]) as { ref: number; category: string }[];
const write = (req: ModelRequest, drop: number[] = []) =>
  okJson({
    posts: asked(req)
      .filter((s) => !drop.includes(s.ref))
      .map((s) => ({ ...FAKE, ref: s.ref, category: s.category, idea: `Idea ${s.ref}`, caption_social_en: `CAPTION-${s.ref}`, pinned_comment_ar: "اكتب عايز" })),
  });

function harness(o: { run?: Partial<RunRow>; entries?: number; writer?: (req: ModelRequest, n: number) => ModelResult; verdicts?: ("pass" | "needs_revision")[] } = {}) {
  const f = createFakeStore({ runs: [makeRun({ type_key: "content_calendar", ...o.run })] });
  let writes = 0;
  const verdicts = [...(o.verdicts ?? ["pass"])];
  const model = scriptedModel((req) => {
    const a = agentOf(req);
    if (a === "director_plan") return okJson(PLAN);
    if (a === "qa_reviewer") return okJson({ ...(cannedOutput("qa") as object), verdict: verdicts.shift() ?? "pass" });
    if (a === "director_consolidate") return okJson({ ...specialist(a, []), narrative: "CONSOLIDATED" });
    if (a === "calendar_writer") return (o.writer ?? ((r) => write(r)))(req, ++writes);
    return okJson(specialist(a, a === "content_social" ? plan(o.entries ?? 10) : []));
  });
  const deps: Deps = {
    store: f.store,
    callModel: model.fn,
    runner: { runSpecialists: (specs: StepSpec[]) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    waitForAnswers: async () => "pending",
  };
  const requests = (agent: string) => model.requests.filter((r) => agentOf(r) === agent);
  const run = () => f.runs.get("run-1")!;
  const calendar = () => (run().result as { data: { data: { calendar: Record<string, string>[] } } }).data.data.calendar;
  const steps = async () => (await f.store.listSteps("run-1")).map((s) => s.step_key);
  return { f, deps, model, requests, run, calendar, steps, order: () => model.requests.map(agentOf) };
}

describe("a content calendar run", () => {
  it("writes every planned post in batches, between the specialists and the consolidation", async () => {
    const h = harness();
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect((await h.steps()).filter((k) => k.startsWith("cal:")).sort()).toEqual(["cal:1", "cal:2", "cal:3"]);
    const order = h.order();
    expect(order.indexOf("calendar_writer")).toBeGreaterThan(order.lastIndexOf("creative"));
    expect(order.lastIndexOf("calendar_writer")).toBeLessThan(order.indexOf("director_consolidate"));
    expect(h.calendar()).toHaveLength(10);
    expect(h.calendar().map((c) => c.date)).toEqual(plan(10).map((p) => p.date));
    expect(h.calendar()[9]).toMatchObject({ topic: "Idea 10", caption_social_en: "CAPTION-10" });
    // Engagement posts never keep a pinned comment, whatever the writer sent.
    expect(h.calendar()[0].pinned_comment_ar).toBe("");
    expect(h.calendar()[1].pinned_comment_ar).toBe("اكتب عايز");
    // The reviewer reads the posts that will be published.
    expect(h.requests("qa_reviewer")[0].user).toContain("CAPTION-7");
  });

  it("gives the planner of dates today's date, and the writer the whole plan and the strategy", async () => {
    const h = harness({ run: { created_at: "2026-12-02T09:00:00Z" } });
    await advanceRun(h.deps, "run-1");
    expect(h.requests("content_social")[0].user).toContain("TODAY\n2026-12-02");
    const first = h.requests("calendar_writer")[0].user;
    expect(first).toContain("Topic 10");
    expect(first).toContain("NARR-content_social");
    expect(first).toContain("CLIENT PROFILE");
    expect(asked(h.requests("calendar_writer")[0]).map((s) => s.ref)).toEqual([1, 2, 3, 4]);
  });

  it("asks again, saying what was wrong, when a batch comes back short", async () => {
    const h = harness({ entries: 4, writer: (req, n) => (n === 1 ? write(req, [3]) : write(req)) });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.requests("calendar_writer")[1].user).toContain("post 3 is missing");
    expect(h.calendar().every((c) => c.caption_social_en)).toBe(true);
  });

  it("does not write the posts again for a QA revision, nor send them back to the consolidation", async () => {
    const h = harness({ verdicts: ["needs_revision", "pass"] });
    await advanceRun(h.deps, "run-1");
    expect(h.requests("calendar_writer")).toHaveLength(3);
    expect(h.requests("director_consolidate")[1].user).not.toContain("CAPTION-1");
    expect(h.calendar()[0].caption_social_en).toBe("CAPTION-1");
  });

  it("fails the run when the posts cannot be written", async () => {
    const h = harness({ writer: () => modelError("credits") });
    await advanceRun(h.deps, "run-1");
    expect(h.run()).toMatchObject({ status: "failed", error_code: "credits" });
    expect(h.order()).not.toContain("director_consolidate");
  });

  it("writes nothing when there are no dates, or for another kind of deliverable", async () => {
    const none = harness({ entries: 0 });
    await advanceRun(none.deps, "run-1");
    expect(none.run().status).toBe("completed");
    expect(none.order()).not.toContain("calendar_writer");
    const other = harness({ run: { type_key: "custom" } });
    await advanceRun(other.deps, "run-1");
    expect(other.order()).not.toContain("calendar_writer");
  });
});
