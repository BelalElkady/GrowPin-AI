import { describe, expect, it } from "vitest";
import { summarizeRun } from "@/lib/runs/live";

const plan = { steps: [{ agent: "strategy" }, { agent: "paid_media" }, { agent: "crm_automation" }] };
const s = (stepKey: string, status: string) => ({ stepKey, status });

describe("summarizeRun", () => {
  it("does not know the size of the job until the Director has planned it", () => {
    expect(summarizeRun(null, [])).toEqual({ done: 0, total: null, phase: { kind: "planning" } });
    expect(summarizeRun(null, [s("plan", "running")])).toMatchObject({ total: null, phase: { kind: "planning" } });
  });

  it("counts the plan, each specialist, the consolidation and the review as the steps", () => {
    const r = summarizeRun(plan, [s("plan", "completed"), s("spec:strategy", "running")]);
    expect(r.total).toBe(6);
    expect(r.done).toBe(1);
    expect(r.phase).toEqual({ kind: "agent", agent: "strategy" });
  });

  it("says what is being worked on now: a specialist, the report, or the review", () => {
    const done = [s("plan", "completed"), s("spec:strategy", "completed"), s("spec:paid_media", "completed"), s("spec:crm_automation", "completed")];
    expect(summarizeRun(plan, [...done, s("consolidate", "running")]).phase).toEqual({ kind: "consolidating" });
    expect(summarizeRun(plan, [...done, s("consolidate", "completed"), s("qa", "running")]).phase).toEqual({ kind: "review" });
    expect(summarizeRun(plan, [...done, s("consolidate", "completed"), s("qa", "running")]).done).toBe(5);
  });

  it("shows the first of several specialists running side by side", () => {
    const r = summarizeRun(plan, [s("plan", "completed"), s("spec:paid_media", "running"), s("spec:strategy", "running")]);
    expect(r.phase).toEqual({ kind: "agent", agent: "paid_media" });
  });

  it("is idle between steps (nothing running right now), and never counts past the total", () => {
    expect(summarizeRun(plan, [s("plan", "completed")]).phase).toEqual({ kind: "idle" });
    const many = [s("plan", "completed"), s("spec:strategy", "completed"), s("spec:paid_media", "completed"), s("spec:crm_automation", "completed"), s("consolidate", "completed"), s("qa", "completed"), s("consolidate_r1", "completed"), s("qa_r1", "completed")];
    expect(summarizeRun(plan, many).done).toBe(6);
  });

  it("a revision round after the review reads as consolidating and review again", () => {
    expect(summarizeRun(plan, [s("consolidate_r1", "running")]).phase).toEqual({ kind: "consolidating" });
    expect(summarizeRun(plan, [s("qa_r1", "running")]).phase).toEqual({ kind: "review" });
  });
});

describe("summarizeRun for a content calendar", () => {
  const s = (stepKey: string, status: string) => ({ stepKey, status });
  const cal = { steps: [{ agent: "content_social" }] };

  it("says the posts are being written, and counts the writing as one more step", () => {
    const r = summarizeRun(cal, [s("plan", "completed"), s("spec:content_social", "completed"), s("cal:1", "completed"), s("cal:2", "running")]);
    expect(r).toEqual({ done: 2, total: 5, phase: { kind: "writing" } });
    const after = summarizeRun(cal, [s("plan", "completed"), s("spec:content_social", "completed"), s("cal:1", "completed"), s("cal:2", "completed"), s("consolidate", "running")]);
    expect(after.done).toBe(3);
  });
});

describe("summarizeRun with the quality check switched off", () => {
  it("does not wait for a check that will not come", () => {
    const plan = { steps: [{ agent: "content_social" }], review: false };
    expect(summarizeRun(plan, []).total).toBe(3);
  });
});

describe("summarizeRun with an account check", () => {
  const s = (stepKey: string, status: string) => ({ stepKey, status });
  const cal = { steps: [{ agent: "content_social" }] };

  it("counts the check as one more step once it exists, and not before", () => {
    expect(summarizeRun(cal, [s("plan", "completed")]).total).toBe(4);
    expect(summarizeRun(cal, [s("plan", "completed"), s("check:account", "running")]).total).toBe(5);
    expect(summarizeRun(cal, [s("plan", "completed"), s("check:account", "completed")])).toMatchObject({ done: 2, total: 5 });
  });

  it("says the account is being checked while the check runs", () => {
    expect(summarizeRun(cal, [s("plan", "completed"), s("check:account", "running")]).phase).toEqual({ kind: "checking" });
    expect(summarizeRun(cal, [s("plan", "completed"), s("check:account", "completed")]).phase).toEqual({ kind: "idle" });
  });
});

describe("summarizeRun with a plan's account checks", () => {
  it("counts each account and says they are being checked", () => {
    const s = (stepKey: string, status: string) => ({ stepKey, status });
    const team = { managers: ["marketing"], steps: [{ agent: "seo" }] };
    const r = summarizeRun(team, [s("plan", "completed"), s("check:instagram", "completed"), s("check:facebook", "running")]);
    expect(r).toEqual({ done: 2, total: 1 + 2 + 1 + 1 + 2, phase: { kind: "checking" } });
  });
});

describe("summarizeRun with managers", () => {
  const team = { managers: ["marketing", "sales"], steps: [{ agent: "seo" }, { agent: "b2b_sales" }] };

  it("counts the briefs and the departments' reports, which one manager alone does not write", () => {
    expect(summarizeRun(team, []).total).toBe(1 + 2 + 2 + 2 + 2);
    expect(summarizeRun({ managers: ["marketing"], steps: [{ agent: "seo" }] }, []).total).toBe(1 + 1 + 1 + 2);
  });

  it("says which manager is briefing or putting its part together", () => {
    expect(summarizeRun(null, [s("plan", "completed"), s("brief:sales", "running")])).toEqual({ done: 1, total: null, phase: { kind: "briefing", manager: "sales" } });
    expect(summarizeRun(team, [s("combine:marketing", "running")]).phase).toEqual({ kind: "combining", manager: "marketing" });
  });
});
