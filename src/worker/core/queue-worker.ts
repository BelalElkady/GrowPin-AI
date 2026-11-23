import { digestSource } from "./digest";
import { advanceRun } from "./run";
import { executeStep } from "./step";
import type { Deps } from "./types";

export type QueueWorkerOptions = {
  runConcurrency: number;
  digestConcurrency: number;
  leaseSeconds: number;
  renewEveryMs: number;
  retryDelaySeconds: number;
  /** One line per event; never receives model output, prompts or secrets. */
  log?: (line: string) => void;
};

const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");

/**
 * Takes runs and digests from the database queue and works on them. A run is held only while
 * a pass runs: "retry later" and crashes give it back with a delay, "waiting" and "done" give it
 * back at once. The database decides what may be claimed (leases, delays, 2 runs per agency).
 */
export function createQueueWorker(base: Pick<Deps, "store" | "callModel">, o: QueueWorkerOptions) {
  const { store } = base;
  const log = o.log ?? (() => {});
  const inFlight = new Set<Promise<void>>();
  let runs = 0;
  let digests = 0;
  let stopping = false;
  let ticking = false;

  const deps: Deps = {
    ...base,
    runner: { runSpecialists: (specs) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    // Nothing waits in place: a run without answers is released and picked up again once answered.
    waitForAnswers: async (id) => ((await store.getRun(id))?.answers ? "answered" : "pending"),
  };

  function track(p: Promise<void>) {
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p));
  }

  async function runPass(id: string) {
    runs++;
    const renew = setInterval(() => {
      store.renewRun(id, o.leaseSeconds).catch((e) => log(`run ${id} lease renewal failed: ${errorName(e)}`));
    }, o.renewEveryMs);
    try {
      let delay = 0;
      let crashed = false;
      let state = "crashed";
      try {
        state = (await advanceRun(deps, id)).state;
        if (state === "retry_later") delay = o.retryDelaySeconds;
      } catch (e) {
        crashed = true;
        delay = o.retryDelaySeconds;
        log(`run ${id} pass failed: ${errorName(e)}`);
      }
      clearInterval(renew);
      const failed = await store.releaseRun(id, delay, crashed);
      log(`run ${id} ${failed ? `failed: ${failed}` : state}`);
    } catch (e) {
      log(`run ${id} release failed: ${errorName(e)}`);
    } finally {
      clearInterval(renew);
      runs--;
    }
  }

  async function digestPass(id: string, attempt: number) {
    digests++;
    try {
      let delay = 0;
      try {
        const r = await digestSource(deps, id, attempt);
        if (r === "retry") delay = o.retryDelaySeconds;
        log(`digest ${id} attempt ${attempt}: ${r}`);
      } catch (e) {
        delay = o.retryDelaySeconds;
        log(`digest ${id} attempt ${attempt} failed: ${errorName(e)}`);
      }
      await store.releaseDigest(id, delay);
    } catch (e) {
      log(`digest ${id} release failed: ${errorName(e)}`);
    } finally {
      digests--;
    }
  }

  return {
    /** Fills free slots with claimable runs and digests. */
    async tick() {
      if (stopping || ticking) return;
      ticking = true;
      try {
        while (!stopping && runs < o.runConcurrency) {
          const id = await store.claimRun(o.leaseSeconds);
          if (!id) break;
          log(`run ${id} claimed`);
          track(runPass(id));
        }
        while (!stopping && digests < o.digestConcurrency) {
          const d = await store.claimDigest(o.leaseSeconds);
          if (!d) break;
          track(digestPass(d.digestId, d.attempt));
        }
      } finally {
        ticking = false;
      }
    },
    /** Resolves when nothing is in flight. */
    async idle() {
      while (inFlight.size) await Promise.all([...inFlight]);
    },
    async housekeeping() {
      const r = await store.housekeeping();
      if (r.expiredRuns || r.failedDigests)
        log(`housekeeping: ${r.expiredRuns} unanswered runs cancelled, ${r.failedDigests} digests failed`);
    },
    /** Stops claiming and waits for in-flight work to finish. */
    async stop() {
      stopping = true;
      while (ticking) await new Promise((r) => setTimeout(r, 10));
      await this.idle();
    },
  };
}
