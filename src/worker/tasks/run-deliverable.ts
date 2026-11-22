import { task, wait } from "@trigger.dev/sdk";
import { CLARIFICATION_TIMEOUT } from "../core/limits";
import { advanceRun } from "../core/run";
import type { Deps, StepResult } from "../core/types";
import { callModel, workerStore } from "./deps";
import { runStep } from "./run-step";

const MAX_PAUSES = 10;
const FINISHED = new Set(["needs_revision", "blocked", "failed", "cancelled", "completed"]);

// One job per run (dispatched with idempotencyKey = runId and concurrencyKey = agencyId).
// It re-reads everything from the database and trusts nothing in its payload but the id.
export const runDeliverable = task({
  id: "run-deliverable",
  concurrency: { perKey: 2 },
  maxDuration: 3600,
  run: async ({ runId }: { runId: string }) => {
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

    for (let i = 0; i <= MAX_PAUSES; i++) {
      const { state } = await advanceRun(deps, runId);
      if (state !== "retry_later") return { state };
      if (i < MAX_PAUSES) await wait.for({ seconds: 30 });
    }
    const run = await store.getRun(runId);
    if (run && !FINISHED.has(run.status))
      await store.updateRun(runId, { status: "failed", error_code: "upstream", finished_at: new Date().toISOString() });
    return { state: "done" as const };
  },
});
