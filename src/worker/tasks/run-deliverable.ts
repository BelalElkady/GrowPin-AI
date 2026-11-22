import { task, wait } from "@trigger.dev/sdk";
import { driveRun } from "../core/host";
import { CLARIFICATION_TIMEOUT, PAUSE_SECONDS } from "../core/limits";
import type { Deps, StepResult } from "../core/types";
import { callModel, workerStore } from "./deps";
import { runStep } from "./run-step";

const ATTEMPTS = 3;
const FINISHED = new Set(["needs_revision", "blocked", "failed", "cancelled", "completed"]);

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
      async waitForAnswers(id) {
        const token = await wait.createToken({
          timeout: CLARIFICATION_TIMEOUT,
          idempotencyKey: `answers:${id}`,
          idempotencyKeyTTL: "8d",
        });
        try {
          await store.setWait(id, token.id);
        } catch {
          // The user answered (or cancelled) before the token was stored.
          const run = await store.getRun(id);
          return !run || run.answers || FINISHED.has(run.status) ? "answered" : "timeout";
        }
        const r = await wait.forToken(token.id);
        return r.ok ? "answered" : "timeout";
      },
    };
    return driveRun(deps, runId, {
      pause: () => wait.for({ seconds: PAUSE_SECONDS }),
      finalAttempt: ctx.attempt.number >= ATTEMPTS,
    });
  },
});
