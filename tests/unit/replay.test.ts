import { describe, expect, it } from "vitest";
import { officeOf } from "@/lib/runs/office";
import { REPLAY_SECONDS, replayOf, type TimedRun, type TimedStep } from "@/lib/runs/replay";

const T0 = Date.parse("2026-12-24T10:00:00Z");
const at = (s: number | null) => (s === null ? null : new Date(T0 + s * 1000).toISOString());
const step = (stepKey: string, start: number | null, end: number | null, status = "completed"): TimedStep => ({ stepKey, status, startedAt: at(start), finishedAt: at(end) });
const plan = { managers: ["marketing"], steps: [{ agent: "strategy", depends_on: [], by: "marketing" }, { agent: "seo", depends_on: [], by: "marketing" }] };
const steps = [
  step("plan", 0, 10),
  step("brief:marketing", 10, 20),
  step("spec:strategy", 20, 60),
  step("spec:seo", 20, 40),
  step("consolidate", 60, 80),
  step("qa", 80, 100),
];
const run = (o: Partial<TimedRun> = {}): TimedRun => ({ flow: 2, status: "completed", plan, steps, hasReport: true, ...o });
const statusAt = (r: TimedRun, t: number) => Object.fromEntries(replayOf(r)!.at(t).steps.map((s) => [s.stepKey, s.status]));

describe("replayOf", () => {
  it("plays a whole run in about 45 seconds, in proportion", () => {
    const r = replayOf(run())!;
    expect(r.length).toBe(REPLAY_SECONDS);
    // 100 real seconds, so half way is second 50: Strategy still works and SEO has finished.
    expect(statusAt(run(), r.length / 2)).toEqual({ plan: "completed", "brief:marketing": "completed", "spec:strategy": "running", "spec:seo": "completed" });
  });

  it("starts with only the first step at work", () => {
    expect(replayOf(run())!.at(0)).toEqual({ flow: 2, status: "running", plan: null, steps: [{ stepKey: "plan", status: "running" }], hasReport: false });
  });

  it("knows the plan only once the briefs are finished", () => {
    const r = replayOf(run())!;
    expect(r.at((15 / 100) * r.length).plan).toBeNull();
    expect(r.at((21 / 100) * r.length).plan).toBe(plan);
  });

  it("ends in the same office as the run itself", () => {
    const r = replayOf(run())!;
    const { status, hasReport, flow } = run();
    const now = officeOf({ flow, plan, status, hasReport, steps: steps.map(({ stepKey, status }) => ({ stepKey, status })) }, null);
    expect(officeOf(r.at(r.length), null)).toEqual(now);
    expect(officeOf(r.at(999), null)).toEqual(now);
  });

  it("cuts time in which nobody worked to one second", () => {
    // Re-run from the quality check a day later.
    const later = run({ steps: [...steps.slice(0, 5), step("qa", 86_400, 86_420)] });
    const r = replayOf(later)!;
    expect(r.length).toBe(REPLAY_SECONDS);
    const states = Array.from({ length: REPLAY_SECONDS * 10 }, (_, i) => r.at(i / 10).steps);
    const idle = states.filter((s) => !s.some((x) => x.status === "running")).length / 10;
    expect(idle).toBeGreaterThan(0.8);
    expect(idle).toBeLessThan(1.3);
  });

  it("shows a failure when it happened, and what never ran only at the end", () => {
    const failed = run({ status: "failed", hasReport: false, steps: [...steps.slice(0, 2), step("spec:strategy", 20, 60, "failed"), step("spec:seo", 20, 40), step("consolidate", null, null, "blocked")] });
    const r = replayOf(failed)!;
    expect(statusAt(failed, r.length - 0.01)).not.toHaveProperty("consolidate");
    expect(statusAt(failed, r.length)).toMatchObject({ "spec:strategy": "failed", consolidate: "blocked" });
  });

  it("copes with a step that never got an end time", () => {
    const cancelled = run({ status: "cancelled", steps: [step("plan", 0, 10), step("brief:marketing", 10, null, "cancelled")] });
    const r = replayOf(cancelled)!;
    expect(r.length).toBe(REPLAY_SECONDS);
    expect(statusAt(cancelled, r.length)).toMatchObject({ "brief:marketing": "cancelled" });
  });

  it("has nothing to play while a run is going, or when no times were saved", () => {
    expect(replayOf(run({ status: "running" }))).toBeNull();
    expect(replayOf(run({ status: "waiting_for_input" }))).toBeNull();
    expect(replayOf(run({ steps: [step("plan", null, null)] }))).toBeNull();
    expect(replayOf(run({ steps: [] }))).toBeNull();
  });
});
