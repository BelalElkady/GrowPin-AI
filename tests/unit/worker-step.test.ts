import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import { executeStep } from "@/worker/core/step";
import type { StepSpec } from "@/worker/core/types";
import { createFakeStore, makeRun, modelError, okJson, scriptedModel, SPECIALISTS } from "./worker-fake-store";

const SPEC_OUT = cannedOutput("specialist");
const spec = (over: Partial<StepSpec> = {}): StepSpec => ({
  runId: "run-1",
  stepKey: "spec:strategy",
  agentKey: "strategy",
  task: "Plan the strategy",
  dependsOn: [],
  userMessage: "CONTEXT",
  kind: "specialist",
  language: "en",
  ...over,
});
const running = () => createFakeStore({ runs: [makeRun({ status: "running" })] });

describe("executeStep", () => {
  it("returns the stored output for a completed step without calling the model", async () => {
    const f = running();
    const first = scriptedModel([okJson(SPEC_OUT)]);
    const r1 = await executeStep({ store: f.store, callModel: first.fn }, spec());
    expect(r1).toMatchObject({ status: "completed", narrative: "FAKE-MODEL-OUTPUT narrative" });
    const second = scriptedModel([]);
    const r2 = await executeStep({ store: f.store, callModel: second.fn }, spec());
    expect(r2).toEqual(r1);
    expect(second.requests).toHaveLength(0);
    expect(f.calls).toHaveLength(1);
  });

  it("returns busy and makes no model call when the step is already running", async () => {
    const f = running();
    await f.store.claimStep("run-1", "spec:strategy", "strategy", [], "t"); // another worker holds it
    const m = scriptedModel([]);
    expect(await executeStep({ store: f.store, callModel: m.fn }, spec())).toEqual({ status: "busy" });
    expect(m.requests).toHaveLength(0);
  });

  it("returns busy without a model call when the run was cancelled", async () => {
    const f = createFakeStore({ runs: [makeRun({ status: "cancelled" })] });
    const m = scriptedModel([]);
    expect(await executeStep({ store: f.store, callModel: m.fn }, spec())).toEqual({ status: "busy" });
    expect(m.requests).toHaveLength(0);
  });

  it("marks invalid JSON incomplete and asks for a retry, then fails on the third attempt", async () => {
    const f = running();
    const bad = { ok: true as const, text: "not json", toolCalls: [], usage: { tokensIn: 1, tokensOut: 1, costUsd: 0.001 }, latencyMs: 1 };
    const m = scriptedModel([bad, bad, bad]);
    const deps = { store: f.store, callModel: m.fn };
    expect(await executeStep(deps, spec())).toEqual({ status: "retry", error: "invalid_output" });
    expect([...f.steps.values()][0]).toMatchObject({ status: "incomplete", attempt: 1, error_code: "invalid_output" });
    expect(await executeStep(deps, spec())).toEqual({ status: "retry", error: "invalid_output" });
    expect(await executeStep(deps, spec())).toEqual({ status: "failed", error: "invalid_output" });
    expect([...f.steps.values()][0]).toMatchObject({ status: "incomplete", attempt: 3 });
    // A fourth call claims nothing and calls no model.
    expect(await executeStep(deps, spec())).toEqual({ status: "failed", error: "invalid_output" });
    expect(m.requests).toHaveLength(3);
    expect(f.calls).toHaveLength(3);
  });

  it("retries a retryable provider error as failed", async () => {
    const f = running();
    const m = scriptedModel([modelError("rate_limited"), okJson(SPEC_OUT)]);
    const deps = { store: f.store, callModel: m.fn };
    expect(await executeStep(deps, spec())).toEqual({ status: "retry", error: "rate_limited" });
    expect([...f.steps.values()][0]).toMatchObject({ status: "failed", error_code: "rate_limited" });
    expect(await executeStep(deps, spec())).toMatchObject({ status: "completed" });
  });

  it.each(["credits", "refused", "not_configured", "bad_request"] as const)("fails at once on %s", async (code) => {
    const f = running();
    const m = scriptedModel([modelError(code)]);
    const deps = { store: f.store, callModel: m.fn };
    expect(await executeStep(deps, spec())).toEqual({ status: "failed", error: code });
    expect([...f.steps.values()][0]).toMatchObject({ status: "failed", attempt: 1, error_code: code });
    expect(await executeStep(deps, spec())).toEqual({ status: "failed", error: code });
    expect(m.requests).toHaveLength(1);
  });

  it("refuses to call the model once the run cost reached its ceiling", async () => {
    const f = createFakeStore({ runs: [makeRun({ status: "running", cost_ceiling_usd: 0.02 })] });
    const m = scriptedModel([okJson(SPEC_OUT, 0.02)]);
    await executeStep({ store: f.store, callModel: m.fn }, spec());
    const r = await executeStep({ store: f.store, callModel: m.fn }, spec({ stepKey: "spec:seo", agentKey: "seo" }));
    expect(r).toEqual({ status: "failed", error: "cost_ceiling" });
    expect(m.requests).toHaveLength(1);
    expect(f.steps.get("step-2")).toMatchObject({ status: "failed", error_code: "cost_ceiling" });
    expect(f.calls).toHaveLength(1); // no ai_call without a model call
  });

  it("records tokens and cost with the step in one finish call", async () => {
    const f = running();
    const m = scriptedModel([okJson(SPEC_OUT, 0.0042)]);
    await executeStep({ store: f.store, callModel: m.fn }, spec());
    expect(f.finishes).toHaveLength(1);
    expect(f.finishes[0].outcome).toMatchObject({
      status: "completed",
      agentKey: "strategy",
      version: 1,
      model: "test/model",
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.0042,
      outcome: "ok",
    });
    expect(f.steps.get("step-1")).toMatchObject({ tokens_in: 100, tokens_out: 50, cost_usd: 0.0042 });
  });

  it("sends the active prompt with the fixed contract, the agent's settings and a long timeout", async () => {
    const f = running();
    const m = scriptedModel([okJson(SPEC_OUT)]);
    await executeStep({ store: f.store, callModel: m.fn }, spec({ language: "ar" }));
    const req = m.requests[0];
    expect(req.system.startsWith("PROMPT-strategy")).toBe(true);
    expect(req.system).toContain("Modern Standard Arabic");
    expect(req).toMatchObject({ model: "test/model", user: "CONTEXT", maxTokens: 4000, temperature: 0.4 });
    expect(req.jsonSchema?.name).toBe("growpin_specialist");
  });

  it("rejects a planner output that fails validatePlan as incomplete with invalid_plan", async () => {
    const f = running();
    const badPlan = { ...(cannedOutput("planner") as object), steps: [{ agent: "growth_hacker", task: "t", depends_on: [], rationale: "r" }] };
    const m = scriptedModel([okJson(badPlan)]);
    const r = await executeStep(
      { store: f.store, callModel: m.fn },
      spec({ stepKey: "plan", agentKey: "director_plan", kind: "planner", planCheck: { specialists: SPECIALISTS, core: ["strategy"], requested: [] } }),
    );
    expect(r).toEqual({ status: "retry", error: "invalid_plan" });
    const s = f.steps.get("step-1")!;
    expect(s).toMatchObject({ status: "incomplete", error_code: "invalid_plan" });
    expect(JSON.stringify(f.finishes[0].outcome.data)).toContain("growth_hacker");
    expect(f.calls).toHaveLength(1); // the call is still billed
  });

  it("uses the plan objective and the QA summary as the step narrative", async () => {
    const f = running();
    const m = scriptedModel([okJson(cannedOutput("qa"))]);
    const r = await executeStep({ store: f.store, callModel: m.fn }, spec({ stepKey: "qa", agentKey: "qa_reviewer", kind: "qa" }));
    expect(r).toMatchObject({ status: "completed", narrative: "FAKE-MODEL-OUTPUT summary" });
  });
});
