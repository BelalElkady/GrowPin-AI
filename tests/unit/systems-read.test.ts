import { describe, expect, it, vi } from "vitest";
import { figuresFromDeals } from "@/lib/systems/figures";
import { createQueueWorker } from "@/worker/core/queue-worker";
import type { Deps } from "@/worker/core/types";
import { SystemFailure } from "@/worker/systems/http";
import { readSystem, refreshForRun, type SystemReader } from "@/worker/systems/read";
import { createFakeStore } from "./worker-fake-store";

const FIGURES = figuresFromDeals("hubspot", [], new Date("2026-12-24T10:00:00Z"), false);
const OPTS = { runConcurrency: 4, digestConcurrency: 2, leaseSeconds: 120, renewEveryMs: 60_000, retryDelaySeconds: 30 };
const never = (() => new Promise(() => {})) as SystemReader;
const noModel = (async () => {
  throw new Error("no model call expected");
}) as unknown as Deps["callModel"];

// A store with these connections waiting to be read, and what was recorded about them.
function setup(ids: string[] = ["s1"]) {
  const f = createFakeStore();
  f.runs.clear();
  const due = [...ids];
  const saved: { id: string; token: string; figures: unknown; error: string | null }[] = [];
  f.store.claimSystem = async (id) => {
    const at = id === null ? 0 : due.indexOf(id);
    const next = at < 0 ? undefined : due.splice(at, 1)[0];
    return next ? { id: next, clientId: "client-1", provider: "hubspot", address: null, database: null, secret: '{"key":"very-secret","login":null}', token: `t-${next}` } : null;
  };
  f.store.finishSystem = async (id, token, figures, error) => {
    saved.push({ id, token, figures, error });
    return true;
  };
  return { store: f.store, saved, f };
}

describe("readSystem", () => {
  it("saves the figures under the claim's token", async () => {
    const { store, saved } = setup();
    const reader = vi.fn<SystemReader>(async () => FIGURES);
    expect(await readSystem({ store, readers: { hubspot: reader } }, null)).toBe("read");
    expect(reader.mock.calls[0][0]).toEqual({ key: "very-secret", login: null, address: null, database: null });
    expect(saved).toEqual([{ id: "s1", token: "t-s1", figures: FIGURES, error: null }]);
    expect(await readSystem({ store, readers: { hubspot: reader } }, null)).toBe("none");
  });

  it("saves the reason of a failure, and logs an unexpected one by name only", async () => {
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    const a = setup();
    await readSystem({ store: a.store, log, readers: { hubspot: async () => Promise.reject(new SystemFailure("key_refused")) } }, null);
    expect(a.saved[0]).toMatchObject({ figures: null, error: "key_refused" });
    const b = setup();
    await readSystem({ store: b.store, log, readers: { hubspot: async () => Promise.reject(new TypeError("very-secret")) } }, null);
    expect(b.saved[0]).toMatchObject({ figures: null, error: "bad_answer" });
    expect(lines.join()).toContain("TypeError");
    expect(lines.join()).not.toContain("very-secret");
  });

  it("ends a read that takes too long, even one that does not listen", async () => {
    const { store, saved } = setup();
    expect(await readSystem({ store, readers: { hubspot: never } }, null, 20)).toBe("failed");
    expect(saved[0]).toMatchObject({ error: "timeout" });
  });

  it("saves nothing when the worker stops, so that it is read again later", async () => {
    const { store, saved } = setup();
    const stop = new AbortController();
    const reading = readSystem({ store, stop: stop.signal, readers: { hubspot: never } }, null);
    stop.abort();
    expect(await reading).toBe("failed");
    expect(saved).toEqual([]);
  });

  it("does not throw when the figures cannot be saved", async () => {
    const { store, saved } = setup();
    const keep = store.finishSystem;
    store.finishSystem = async (id, token, figures, error) => {
      if (figures) throw new Error("too large");
      return keep(id, token, figures, error);
    };
    expect(await readSystem({ store, readers: { hubspot: async () => FIGURES } }, null)).toBe("failed");
    expect(saved[0]).toMatchObject({ error: "bad_answer" });
  });
});

describe("refreshForRun", () => {
  it("reads only the connections whose figures are old", async () => {
    const { store, saved } = setup(["s1", "s2"]);
    store.staleSystems = async () => ["s2"];
    await refreshForRun({ store, readers: { hubspot: async () => FIGURES } }, "client-1");
    expect(saved.map((s) => s.id)).toEqual(["s2"]);
  });

  it("does not hold a run up: a slow read goes on behind it", async () => {
    const { store, saved } = setup();
    store.staleSystems = async () => ["s1"];
    let done!: () => void;
    const slow: SystemReader = () => new Promise((r) => (done = () => r(FIGURES)));
    const behind: Promise<unknown>[] = [];
    await refreshForRun({ store, readers: { hubspot: slow }, track: (p) => behind.push(p) }, "client-1", 20);
    expect(saved).toEqual([]);
    done();
    await Promise.all(behind);
    expect(saved).toHaveLength(1);
  });

  it("waits for a read that is already going on elsewhere", async () => {
    const { store } = setup([]);
    let asked = 0;
    // Someone else has claimed it: it stays old until their figures are saved.
    store.staleSystems = async () => (++asked < 4 ? ["s1"] : []);
    await refreshForRun({ store, readers: { hubspot: async () => FIGURES } }, "client-1", 5_000, 5);
    expect(asked).toBe(4);
  });

  it("does not wait for it longer than for its own, and stops asking then", async () => {
    const { store } = setup([]);
    const claim = vi.spyOn(store, "claimSystem");
    store.staleSystems = async () => ["s1"];
    const behind: Promise<unknown>[] = [];
    await refreshForRun({ store, readers: { hubspot: async () => FIGURES }, track: (p) => behind.push(p) }, "client-1", 40, 5);
    await Promise.all(behind);
    const n = claim.mock.calls.length;
    await new Promise((r) => setTimeout(r, 30));
    expect(claim.mock.calls.length).toBe(n);
  });

  it("never throws", async () => {
    const { store } = setup();
    store.staleSystems = async () => Promise.reject(new Error("db"));
    await expect(refreshForRun({ store, readers: {} }, "client-1")).resolves.toBeUndefined();
  });
});

describe("the worker", () => {
  it("reads at most two connections at a time, and one failing leaves the others alone", async () => {
    const { store, saved } = setup(["s1", "s2", "s3"]);
    const open: (() => void)[] = [];
    let n = 0;
    const reader: SystemReader = () =>
      new Promise((resolve, reject) => {
        const first = n++ === 0;
        open.push(() => (first ? reject(new SystemFailure("unreachable")) : resolve(FIGURES)));
      });
    const w = createQueueWorker({ store, callModel: noModel }, { ...OPTS, systems: { hubspot: reader } });
    await w.tick();
    await vi.waitFor(() => expect(open).toHaveLength(2));
    await w.tick();
    expect(open).toHaveLength(2);
    open.forEach((o) => o());
    await w.idle();
    await w.tick();
    await vi.waitFor(() => expect(open).toHaveLength(3));
    open[2]();
    await w.idle();
    expect(saved.map((s) => s.error)).toEqual(["unreachable", null, null]);
  });

  it("stops without waiting for a read", async () => {
    const { store, saved } = setup();
    const w = createQueueWorker({ store, callModel: noModel }, { ...OPTS, systems: { hubspot: never } });
    await w.tick();
    await w.stop();
    expect(saved).toEqual([]);
  });

  it("claims none without readers, and sends the reminders with its housekeeping", async () => {
    const { store } = setup();
    const claim = vi.spyOn(store, "claimSystem");
    const remind = vi.fn(async () => 2);
    store.systemReminders = remind;
    const lines: string[] = [];
    const w = createQueueWorker({ store, callModel: noModel }, { ...OPTS, log: (l) => lines.push(l) });
    await w.tick();
    expect(claim).not.toHaveBeenCalled();
    await w.housekeeping();
    expect(remind).toHaveBeenCalledOnce();
    store.systemReminders = async () => Promise.reject(new Error("db"));
    await expect(w.housekeeping()).resolves.toBeUndefined();
  });
});
