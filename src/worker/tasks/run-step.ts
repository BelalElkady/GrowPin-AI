import { task } from "@trigger.dev/sdk";
import { executeStep } from "../core/step";
import type { StepResult, StepSpec } from "../core/types";
import { callModel, workerStore } from "./deps";

// One specialist step. "retry" and "busy" throw so Trigger backs off and tries again; the
// database caps the attempts at 3, so a later try only reads the step's final state.
export const runStep = task({
  id: "run-step",
  retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 5_000, maxTimeoutInMs: 60_000 },
  maxDuration: 900,
  run: async (spec: StepSpec): Promise<StepResult> => {
    const r = await executeStep({ store: workerStore(), callModel }, spec);
    if (r.status === "retry") throw new Error(`step ${spec.stepKey} will retry: ${r.error}`);
    if (r.status === "busy") throw new Error(`step ${spec.stepKey} is busy`);
    return r;
  },
});
