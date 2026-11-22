import { MAX_PAUSES } from "./limits";
import { advanceRun, type AdvanceState } from "./run";
import type { Deps, RunStore } from "./types";

const FINISHED = new Set(["needs_revision", "blocked", "failed", "cancelled", "completed"]);

async function failIfOpen(store: RunStore, runId: string, code: "stalled" | "worker_error") {
  const run = await store.getRun(runId);
  if (run && !FINISHED.has(run.status))
    await store.updateRun(runId, { status: "failed", error_code: code, finished_at: new Date().toISOString() });
}

/**
 * What every host does with a run: advance it, pause while it asks to retry later, and never
 * leave it open. A run still asking to retry after MAX_PAUSES fails with `stalled`; an unexpected
 * error is rethrown so the host can retry, except on its last attempt, where the run fails with
 * `worker_error`.
 */
export async function driveRun(
  deps: Deps,
  runId: string,
  o: { pause: () => Promise<void>; finalAttempt: boolean },
): Promise<AdvanceState> {
  try {
    for (let i = 0; ; i++) {
      const r = await advanceRun(deps, runId);
      if (r.state !== "retry_later") return r;
      if (i >= MAX_PAUSES) break;
      await o.pause();
    }
    await failIfOpen(deps.store, runId, "stalled");
    return { state: "done" };
  } catch (e) {
    if (!o.finalAttempt) throw e;
    try {
      await failIfOpen(deps.store, runId, "worker_error");
    } catch {
      throw e;
    }
    return { state: "done" };
  }
}
