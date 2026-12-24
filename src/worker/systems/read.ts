import type { Provider, SystemFigures } from "@/lib/systems/figures";
import type { RunStore } from "../core/types";
import { type SystemError, SystemFailure } from "./http";

export type SystemAccess = { key: string; login: string | null; address: string | null; database: string | null };
/** Reads a client's system and gives its totals. It throws SystemFailure, and never writes to the system. */
export type SystemReader = (a: SystemAccess, o: { now: Date; signal: AbortSignal }) => Promise<SystemFigures>;
export type SystemReaders = Partial<Record<Provider, SystemReader>>;

export type ReadDeps = {
  store: Pick<RunStore, "claimSystem" | "finishSystem" | "staleSystems">;
  readers: SystemReaders;
  /** The worker is stopping: a read ends at once and nothing is saved, so it is read again later. */
  stop?: AbortSignal;
  /** Told about a read that goes on after its caller stopped waiting. */
  track?: (p: Promise<void>) => void;
  log?: (line: string) => void;
};

export const READ_LIMIT_MS = 5 * 60_000;
// Longer than a read may take, so that nobody else takes the connection meanwhile.
const LEASE_SECONDS = 360;
const WAIT_BEFORE_RUN_MS = 60_000;
const ASK_EVERY_MS = 2_000;

const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");
const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    const end = () => reject(new SystemFailure("timeout"));
    if (signal.aborted) end();
    else signal.addEventListener("abort", end, { once: true });
  });

// Reads one connection: the given one, or the one that has waited longest. The key exists only in here;
// nothing logs it, and what is saved is totals or a reason.
export async function readSystem(d: ReadDeps, id: string | null, limitMs = READ_LIMIT_MS): Promise<"read" | "failed" | "none"> {
  const c = await d.store.claimSystem(id, LEASE_SECONDS);
  if (!c) return "none";
  let figures: SystemFigures | null = null;
  let error: SystemError | null = null;
  try {
    const { key, login } = JSON.parse(c.secret) as { key: string; login: string | null };
    const reader = d.readers[c.provider];
    if (!reader) throw new SystemFailure("bad_answer");
    const limit = AbortSignal.timeout(limitMs);
    const signal = d.stop ? AbortSignal.any([limit, d.stop]) : limit;
    figures = await Promise.race([reader({ key, login, address: c.address, database: c.database }, { now: new Date(), signal }), aborted(signal)]);
  } catch (e) {
    if (d.stop?.aborted) return "failed";
    error = e instanceof SystemFailure ? e.code : "bad_answer";
    d.log?.(`connection ${c.id} could not be read: ${e instanceof SystemFailure ? e.code : errorName(e)}`);
  }
  try {
    await d.store.finishSystem(c.id, c.token, figures, error);
  } catch (e) {
    d.log?.(`connection ${c.id} could not be saved: ${errorName(e)}`);
    if (figures) await d.store.finishSystem(c.id, c.token, null, "bad_answer").catch(() => {});
    return "failed";
  }
  return figures ? "read" : "failed";
}

// Before a run takes its picture of the client: reads the connections whose figures are over a day old.
// The run waits a minute at most and never fails because of them; a slower read goes on behind it.
// One that someone else is reading already is waited for in the same way.
export async function refreshForRun(d: ReadDeps, clientId: string, waitMs = WAIT_BEFORE_RUN_MS, askEveryMs = ASK_EVERY_MS): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const until = Date.now() + waitMs;
  const readOrWait = async (id: string) => {
    while ((await readSystem(d, id)) === "none") {
      if (d.stop?.aborted || Date.now() + askEveryMs > until) return;
      await new Promise((r) => setTimeout(r, askEveryMs));
      if (!(await d.store.staleSystems(clientId)).includes(id)) return;
    }
  };
  try {
    const ids = await d.store.staleSystems(clientId);
    if (!ids.length) return;
    const all = Promise.allSettled(ids.map(readOrWait)).then(() => {});
    d.track?.(all);
    await Promise.race([all, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
  } catch (e) {
    d.log?.(`connections of a run could not be refreshed: ${errorName(e)}`);
  } finally {
    clearTimeout(timer);
  }
}
