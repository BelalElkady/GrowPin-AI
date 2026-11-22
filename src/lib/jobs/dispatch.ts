import { tasks, wait } from "@trigger.dev/sdk";
import type { digestFile } from "@/worker/tasks/digest-file";
import type { runDeliverable } from "@/worker/tasks/run-deliverable";

// Hands background work to Trigger.dev (README rule 17). Server-only: imported from server
// actions. The SDK reads TRIGGER_SECRET_KEY itself; the key never reaches the browser.

export type DispatchResult = { ok: true } | { ok: false; error: "not_configured" | "dispatch_failed" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// JOBS_DISPATCH=off is for e2e and local runs (a local runner does the work); it is ignored
// on Vercel so production can never silently drop jobs.
function mode(): "off" | "missing" | "on" {
  const env = process.env;
  if (env.JOBS_DISPATCH === "off" && !env.VERCEL) return "off";
  if (!env.TRIGGER_SECRET_KEY?.trim()) return "missing";
  return "on";
}

async function send(fn: () => Promise<unknown>): Promise<DispatchResult> {
  const m = mode();
  if (m === "off") return { ok: true };
  if (m === "missing") return { ok: false, error: "not_configured" };
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    console.error("job dispatch failed", e instanceof Error ? e.name : "error");
    return { ok: false, error: "dispatch_failed" };
  }
}

export async function dispatchRun(runId: string, agencyId: string): Promise<DispatchResult> {
  if (!UUID.test(runId) || !UUID.test(agencyId)) return { ok: false, error: "dispatch_failed" };
  return send(() =>
    tasks.trigger<typeof runDeliverable>(
      "run-deliverable",
      { runId },
      // One job per run however often it is dispatched; at most 2 runs at once per agency.
      { idempotencyKey: runId, concurrencyKey: agencyId },
    ),
  );
}

export async function dispatchDigest(digestId: string): Promise<DispatchResult> {
  return send(() => tasks.trigger<typeof digestFile>("digest-file", { digestId }, { tags: ["digest"] }));
}

/** Wakes a run that waits for clarification answers (or for its cancel). */
export async function completeWait(tokenId: string): Promise<DispatchResult> {
  // A lost wake-up would leave an answered run idle until its wait times out, so try 3 times.
  return send(async () => {
    for (let i = 1; ; i++) {
      try {
        return await wait.completeToken(tokenId, { answered: true });
      } catch (e) {
        if (i >= 3) throw e;
        await new Promise((r) => setTimeout(r, 200 * i));
      }
    }
  });
}

/** The worker checks for `cancelled` between stages, so 3b cancels without Trigger. */
export async function cancelJob(runId: string): Promise<DispatchResult> {
  void runId;
  return { ok: true };
}
