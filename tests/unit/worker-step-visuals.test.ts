import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import { executeStep } from "@/worker/core/step";
import type { StepSpec } from "@/worker/core/types";
import { createFakeStore, makeRun, okJson, scriptedModel } from "./worker-fake-store";

const WORDS_ONLY = { narrative: "Only words here.", data: { metrics: [], charts: [], roadmap: [], calendar: [], risks: [], assumptions: [], data_gaps: [] } };
const WITH_VISUALS = cannedOutput("specialist");
const spec = (over: Partial<StepSpec> = {}): StepSpec => ({
  runId: "run-1",
  stepKey: "spec:strategy",
  agentKey: "strategy",
  task: "Plan the strategy",
  dependsOn: [],
  userMessage: "CONTEXT",
  kind: "specialist",
  language: "en",
  requireVisuals: true,
  ...over,
});
const run = () => createFakeStore({ runs: [makeRun({ status: "running" })] });

describe("specialists must come back with figures and a chart", () => {
  it("rejects an answer of words only, and tells the next attempt what is missing", async () => {
    const f = run();
    const m = scriptedModel([okJson(WORDS_ONLY), okJson(WITH_VISUALS)]);
    const deps = { store: f.store, callModel: m.fn };
    const first = await executeStep(deps, spec());
    expect(first).toMatchObject({ status: "retry", error: "invalid_output" });
    expect(m.requests[0].user).not.toContain("REJECTED");
    const second = await executeStep(deps, spec());
    expect(second.status).toBe("completed");
    expect(m.requests[1].user).toContain("YOUR PREVIOUS ANSWER WAS REJECTED");
    expect(m.requests[1].user).toContain("at least 2 metrics");
    expect(m.requests[1].user).toContain("at least one chart");
  });

  it("accepts the last attempt as it is, so a thin answer never fails a run by itself", async () => {
    const f = run();
    const m = scriptedModel([okJson(WORDS_ONLY), okJson(WORDS_ONLY), okJson(WORDS_ONLY)]);
    const deps = { store: f.store, callModel: m.fn };
    expect((await executeStep(deps, spec())).status).toBe("retry");
    expect((await executeStep(deps, spec())).status).toBe("retry");
    expect(await executeStep(deps, spec())).toMatchObject({ status: "completed", narrative: "Only words here." });
    expect(m.requests).toHaveLength(3);
  });

  it("is not applied to a step that does not ask for it", async () => {
    const f = run();
    const m = scriptedModel([okJson(WORDS_ONLY)]);
    const r = await executeStep({ store: f.store, callModel: m.fn }, spec({ requireVisuals: false }));
    expect(r.status).toBe("completed");
  });
});
