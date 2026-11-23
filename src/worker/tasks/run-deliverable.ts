import { task, wait } from "@trigger.dev/sdk";
import { driveRun } from "../core/host";
import { PAUSE_SECONDS } from "../core/limits";
import type { Deps, StepResult } from "../core/types";
import { callModel, workerStore } from "./deps";
import { runStep } from "./run-step";

const ATTEMPTS = 3;

// One job per run (dispatched with idempotencyKey = runId and concurrencyKey = agencyId).
// It re-reads everything from the database and trusts nothing in its payload but the id.
// advanceRun is idempotent, so a retried attempt resumes where the last one stopped; the last
// attempt never leaves the run open (driveRun).
export const runDeliverable = task({
  id: "run-deliverable",
  concurrency: { perKey: 2 },
  maxDuration: 3600,
  retry: { maxAttempts: ATTEMPTS, factor: 2, minTimeoutInMs: 10_000, maxTimeoutInMs: 60_000 },
  run: async ({ runId }: { runId: string }, { ctx }) => {
    const store = workerStore();
    const deps: Deps = {
      store,
      callModel,
      runner: {
        // Specialists run as child tasks in parallel. The database claim, not a Trigger
        // idempotency key, guards against running a step twice.
        async runSpecialists(specs) {
          const batch = await runStep.batchTriggerAndWait(specs.map((payload) => ({ payload })));
          return batch.runs.map((r): StepResult => (r.ok ? r.output : { status: "retry", error: "upstream" }));
        },
      },
      // Removed with Trigger.dev in the next step of the VPS plan; the run is resumed by a new pass.
      waitForAnswers: async (id) => ((await store.getRun(id))?.answers ? "answered" : "pending"),
    };
    return driveRun(deps, runId, {
      pause: () => wait.for({ seconds: PAUSE_SECONDS }),
      finalAttempt: ctx.attempt.number >= ATTEMPTS,
    });
  },
});
