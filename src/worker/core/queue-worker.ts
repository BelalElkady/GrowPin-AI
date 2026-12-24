import type { MetaEnv } from "@/lib/meta/env";
import { accountsUpkeep } from "./accounts-upkeep";
import { digestSource } from "./digest";
import { buildEmail, emailKey, type Mailer } from "./notify-email";
import { advanceRun } from "./run";
import { executeStep } from "./step";
import type { Deps } from "./types";
import { type ReadDeps, readSystem, refreshForRun, type SystemReaders } from "../systems/read";

export type QueueWorkerOptions = {
  runConcurrency: number;
  digestConcurrency: number;
  leaseSeconds: number;
  renewEveryMs: number;
  retryDelaySeconds: number;
  /** Sends run emails when set; without it nothing is claimed. */
  mailer?: Mailer;
  /** Renders PDF exports one at a time when set; without it nothing is claimed. */
  pdf?: { runOnce: () => Promise<string> };
  /**
   * Approval links, when set: their files are copied one link at a time, ended links are cleared on
   * each tick, and housekeeping also expires links and sweeps orphan files.
   */
  approvals?: {
    /** `shouldStop` is asked between files, so that stopping does not wait for a whole link. */
    runOnce: (shouldStop: () => boolean) => Promise<string>;
    cleanup: () => Promise<number>;
    upkeep: () => Promise<{ expired: number; cleaned: number; orphans: number }>;
  };
  /** A send that takes longer counts as failed (default 15 s). */
  emailTimeoutMs?: number;
  /** Reads connected CRMs and ERPs with these, two at a time; without any, none is claimed. */
  systems?: SystemReaders;
  /** Housekeeping honours Meta deletion requests when `env` is set. */
  meta?: { env: MetaEnv | null };
  /** One line per event; never receives model output, prompts or secrets. */
  log?: (line: string) => void;
};

const SYSTEM_READS = 2;
const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");

// A run this process is working on, with the lease it currently holds.
type Pass = { token: string; lost: boolean };

/**
 * Takes runs and digests from the database queue and works on them. A run is held only while
 * a pass runs: "retry later" and crashes give it back with a delay, "waiting" and "done" give it
 * back at once. Leases are renewed while a pass runs; a pass that loses its lease stops at the
 * next stage and leaves the run to its new holder. On stop, passes halt at the next stage and give
 * their runs back. The database decides what may be claimed (leases, delays, 2 runs per agency).
 */
export function createQueueWorker(base: Pick<Deps, "store" | "callModel" | "accountReader">, o: QueueWorkerOptions) {
  const { store } = base;
  const log = o.log ?? (() => {});
  const inFlight = new Set<Promise<void>>();
  const passes = new Map<string, Pass>();
  let digests = 0;
  let stopping = false;
  let ticking = false;
  let emailing = false;
  let exporting = false;
  let copying = false;
  let clearing = false;
  let reading = 0;
  const halt = new AbortController();

  function track(p: Promise<void>) {
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p));
  }

  const systemDeps: ReadDeps | null = o.systems ? { store, readers: o.systems, stop: halt.signal, track, log } : null;

  async function runPass(id: string, pass: Pass) {
    const deps: Deps = {
      ...base,
      runner: { runSpecialists: (specs) => Promise.all(specs.map((s) => executeStep(deps, s))) },
      // Nothing waits in place: a run without answers is released and picked up again once answered.
      waitForAnswers: async (runId) => ((await store.getRun(runId))?.answers ? "answered" : "pending"),
      shouldStop: () => stopping || pass.lost,
      refreshSystems: systemDeps ? (clientId) => refreshForRun(systemDeps, clientId) : undefined,
    };
    const renew = setInterval(() => {
      store
        .renewRun(id, pass.token, o.leaseSeconds)
        .then((held) => {
          if (!held && !pass.lost) {
            pass.lost = true;
            log(`run ${id} lease lost; stopping at the next stage`);
          }
        })
        .catch((e) => log(`run ${id} lease renewal failed: ${errorName(e)}`));
    }, o.renewEveryMs);
    try {
      let delay = 0;
      let crashed = false;
      let state = "crashed";
      try {
        state = (await advanceRun(deps, id)).state;
        // A pass halted by a stop is not a pause: the run is given back at once.
        if (state === "retry_later" && !stopping) delay = o.retryDelaySeconds;
      } catch (e) {
        crashed = true;
        delay = o.retryDelaySeconds;
        log(`run ${id} pass failed: ${errorName(e)}`);
      }
      clearInterval(renew);
      if (pass.lost) {
        // Someone else holds the run now; the stale token could not release it anyway.
        log(`run ${id} left to its new holder`);
        return;
      }
      const failed = await store.releaseRun(id, pass.token, delay, crashed);
      log(`run ${id} ${failed ? `failed: ${failed}` : state}`);
    } catch (e) {
      log(`run ${id} release failed: ${errorName(e)}`);
    } finally {
      clearInterval(renew);
      passes.delete(id);
    }
  }

  async function digestPass(id: string, attempt: number, token: string) {
    digests++;
    let lost = false;
    const renew = setInterval(() => {
      store
        .renewDigest(id, token, o.leaseSeconds)
        .then((held) => {
          if (!held) lost = true;
        })
        .catch((e) => log(`digest ${id} lease renewal failed: ${errorName(e)}`));
    }, o.renewEveryMs);
    try {
      let delay = 0;
      try {
        const r = await digestSource(base, id, attempt);
        if (r === "retry") delay = o.retryDelaySeconds;
        log(`digest ${id} attempt ${attempt}: ${r}`);
      } catch (e) {
        delay = o.retryDelaySeconds;
        log(`digest ${id} attempt ${attempt} failed: ${errorName(e)}`);
      }
      clearInterval(renew);
      if (!lost) await store.releaseDigest(id, token, delay);
    } catch (e) {
      log(`digest ${id} release failed: ${errorName(e)}`);
    } finally {
      clearInterval(renew);
      digests--;
    }
  }

  async function sendEmails(mailer: Mailer) {
    const jobs = await store.claimNotificationEmails(5);
    for (const job of jobs) {
      let ok = false;
      try {
        const m = buildEmail(job, mailer.siteUrl);
        // A hung provider must not hold the worker (or its shutdown): after the timeout the send
        // counts as failed. The idempotency key keeps a late acceptance from delivering twice.
        ok = await Promise.race([
          mailer.send({ to: job.toEmail, subject: m.subject, text: m.text, html: m.html, idempotencyKey: emailKey(job, m) }),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), o.emailTimeoutMs ?? 15_000)),
        ]);
      } catch (e) {
        log(`email ${job.id} failed: ${errorName(e)}`);
      }
      if (ok) await store.markNotificationEmailed(job.id);
      else log(`email ${job.id} not sent; it will be retried`);
    }
  }

  return {
    /** Fills free slots with claimable runs and digests. */
    async tick() {
      if (stopping || ticking) return;
      ticking = true;
      try {
        while (!stopping && passes.size < o.runConcurrency) {
          const claim = await store.claimRun(o.leaseSeconds);
          if (!claim) break;
          const alive = passes.get(claim.runId);
          if (alive) {
            // Our own pass outlived its lease (a slow renewal); it takes the new lease and goes on.
            alive.token = claim.token;
            alive.lost = false;
            log(`run ${claim.runId} lease renewed by a new claim`);
            continue;
          }
          const pass: Pass = { token: claim.token, lost: false };
          passes.set(claim.runId, pass);
          log(`run ${claim.runId} claimed`);
          track(runPass(claim.runId, pass));
        }
        while (!stopping && digests < o.digestConcurrency) {
          const d = await store.claimDigest(o.leaseSeconds);
          if (!d) break;
          track(digestPass(d.digestId, d.attempt, d.token));
        }
        // Connected systems: a free slot asks for the next one due, and a slot that finds none is free again.
        for (; systemDeps && !stopping && reading < SYSTEM_READS; ) {
          reading++;
          track(
            readSystem(systemDeps, null)
              .then(() => {})
              .catch((e) => log(`reading a connection failed: ${errorName(e)}`))
              .finally(() => {
                reading--;
              }),
          );
        }
        // One batch at a time: the next claim waits until this one is finished.
        if (o.mailer && !stopping && !emailing) {
          const mailer = o.mailer;
          emailing = true;
          track(
            sendEmails(mailer)
              .catch((e) => log(`emails failed: ${errorName(e)}`))
              .finally(() => {
                emailing = false;
              }),
          );
        }
        // One PDF at a time: a browser is heavy. Each tick asks again, so a waiting export starts
        // within a poll of the previous one finishing.
        if (o.pdf && !stopping && !exporting) {
          const pdf = o.pdf;
          exporting = true;
          track(
            pdf
              .runOnce()
              .then(() => {})
              .catch((e) => log(`pdf export failed: ${errorName(e)}`))
              .finally(() => {
                exporting = false;
              }),
          );
        }
        // One link's files at a time. Clearing ended links runs beside it, so a long copy does not
        // keep withdrawn files around.
        if (o.approvals && !stopping && !copying) {
          const approvals = o.approvals;
          copying = true;
          track(
            approvals
              .runOnce(() => stopping)
              .then(() => {})
              .catch((e) => log(`approval previews failed: ${errorName(e)}`))
              .finally(() => {
                copying = false;
              }),
          );
        }
        if (o.approvals && !stopping && !clearing) {
          const approvals = o.approvals;
          clearing = true;
          track(
            approvals
              .cleanup()
              .then(() => {})
              .catch((e) => log(`preview clean-up failed: ${errorName(e)}`))
              .finally(() => {
                clearing = false;
              }),
          );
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
      // Upkeep is separate work: its failure (named, never its message) must not stop the rest, nor the rest it.
      let up = { deletions: 0, invalid: 0, choices: 0 };
      try {
        up = await accountsUpkeep({ store, env: o.meta?.env ?? null });
      } catch (e) {
        log(`account upkeep failed: ${errorName(e)}`);
      }
      try {
        const n = await store.systemReminders();
        if (n) log(`${n} reminders of expiring keys sent`);
      } catch (e) {
        log(`key reminders failed: ${errorName(e)}`);
      }
      if (o.approvals) {
        try {
          const a = await o.approvals.upkeep();
          if (a.expired || a.cleaned || a.orphans)
            log(`approvals upkeep: ${a.expired} links expired, ${a.cleaned} previews cleared, ${a.orphans} orphan files removed`);
        } catch (e) {
          log(`approvals upkeep failed: ${errorName(e)}`);
        }
      }
      const r = await store.housekeeping();
      if (r.expiredRuns || r.failedDigests || up.deletions || up.invalid || up.choices)
        log(
          `housekeeping: ${r.expiredRuns} unanswered runs cancelled, ${r.failedDigests} digests failed, ` +
            `${up.deletions} Meta deletions, ` +
            `${up.invalid} invalid deletion requests, ${up.choices} unfinished Page choices cleared`,
        );
    },
    /**
     * Stops claiming. Passes finish the stage they are in (at most one round of model calls),
     * then give their runs back without counting a pause. A link's files are given back after the one
     * being copied, without using up the attempt.
     */
    async stop() {
      stopping = true;
      halt.abort();
      while (ticking) await new Promise((r) => setTimeout(r, 10));
      await this.idle();
    },
  };
}
