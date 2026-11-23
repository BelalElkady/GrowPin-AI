import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import { driveRun } from "@/worker/core/host";
import { MAX_PAUSES, STALE_STEP_MINUTES, RETRY_DELAY_SECONDS, MODEL_TIMEOUT_MS } from "@/worker/core/limits";
import { executeStep } from "@/worker/core/step";
import type { Deps } from "@/worker/core/types";
import { createFakeStore, makeRun, modelError, okJson, scriptedModel } from "./worker-fake-store";

function deps(f: ReturnType<typeof createFakeStore>, fn: Deps["callModel"]): Deps {
  const d: Deps = {
    store: f.store,
    callModel: fn,
    runner: { runSpecialists: (specs) => Promise.all(specs.map((s) => executeStep(d, s))) },
    waitForAnswers: async () => "pending",
  };
  return d;
}

describe("driveRun", () => {
  it("pauses on retry_later and finishes the run", async () => {
    const f = createFakeStore();
    let n = 0;
    const m = scriptedModel((req) => {
      if (req.system.startsWith("PROMPT-director_plan") && n++ === 0) return modelError("timeout");
      const kind = req.jsonSchema!.name.replace("growpin_", "") as "planner";
      return okJson(cannedOutput(kind));
    });
    let pauses = 0;
    const r = await driveRun(deps(f, m.fn), "run-1", { pause: async () => void pauses++, finalAttempt: true });
    expect(r).toEqual({ state: "done" });
    expect(pauses).toBe(1);
    expect(f.runs.get("run-1")!.status).toBe("completed");
  });

  it("marks the run failed with stalled when it never stops asking to retry later", async () => {
    const f = createFakeStore({ runs: [makeRun({ status: "running" })] });
    // Another worker holds the plan step: every pass is busy.
    await f.store.claimStep("run-1", "plan", "director_plan", [], null);
    let pauses = 0;
    const r = await driveRun(deps(f, scriptedModel([]).fn), "run-1", { pause: async () => void pauses++, finalAttempt: true });
    expect(r).toEqual({ state: "done" });
    expect(pauses).toBe(MAX_PAUSES);
    expect(f.runs.get("run-1")).toMatchObject({ status: "failed", error_code: "stalled" });
  });

  it("waits longer than a stale step takes to be reclaimed", () => {
    expect(MAX_PAUSES * RETRY_DELAY_SECONDS * 1000).toBeGreaterThan(STALE_STEP_MINUTES * 60_000 + MODEL_TIMEOUT_MS);
  });

  it("rethrows an unexpected error before the last host attempt, so the host retries", async () => {
    const f = createFakeStore();
    f.store.loadKnowledge = async () => {
      throw new Error("db hiccup");
    };
    await expect(driveRun(deps(f, scriptedModel([]).fn), "run-1", { pause: async () => {}, finalAttempt: false })).rejects.toThrow("db hiccup");
    expect(f.runs.get("run-1")!.status).toBe("running");
  });

  it("fails the run with worker_error on the last host attempt instead of leaving it running", async () => {
    const f = createFakeStore();
    f.store.loadKnowledge = async () => {
      throw new Error("db hiccup");
    };
    const r = await driveRun(deps(f, scriptedModel([]).fn), "run-1", { pause: async () => {}, finalAttempt: true });
    expect(r).toEqual({ state: "done" });
    expect(f.runs.get("run-1")).toMatchObject({ status: "failed", error_code: "worker_error" });
  });

  it("returns waiting without failing the run", async () => {
    const f = createFakeStore();
    const m = scriptedModel(() => okJson({ ...(cannedOutput("planner") as object), questions: ["Q?"] }));
    expect(await driveRun(deps(f, m.fn), "run-1", { pause: async () => {}, finalAttempt: true })).toEqual({ state: "waiting" });
    expect(f.runs.get("run-1")!.status).toBe("waiting_for_input");
  });
});
