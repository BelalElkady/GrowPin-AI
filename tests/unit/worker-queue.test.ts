import { describe, expect, it } from "vitest";
import type { ModelRequest, ModelResult } from "@/lib/ai/openrouter";
import { cannedOutput } from "@/lib/ai/schemas";
import { type ApprovalStore, runApprovalPreviews } from "@/worker/approvals/job";
import { createQueueWorker, type QueueWorkerOptions } from "@/worker/core/queue-worker";
import type { Deps } from "@/worker/core/types";
import { createFakeStore, makeRun, modelError, okJson } from "./worker-fake-store";

const agentOf = (req: ModelRequest) => /^PROMPT-([a-z0-9_]+)/.exec(req.system)?.[1] ?? "?";
const kindOf = (req: ModelRequest) => req.jsonSchema!.name.replace("growpin_", "") as "planner";
const canned = (req: ModelRequest) => okJson(cannedOutput(kindOf(req)));
const OPTS = { runConcurrency: 4, digestConcurrency: 2, leaseSeconds: 120, renewEveryMs: 60_000, retryDelaySeconds: 30 };

function model(reply: (req: ModelRequest) => ModelResult | Promise<ModelResult>) {
  const requests: ModelRequest[] = [];
  const fn = (async (req: ModelRequest) => {
    requests.push(req);
    return reply(req);
  }) as Deps["callModel"];
  return { fn, requests };
}

function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
}

describe("queue worker", () => {
  it("claims a queued run, completes it and releases it", async () => {
    const f = createFakeStore();
    const w = createQueueWorker({ store: f.store, callModel: model(canned).fn }, OPTS);
    await w.tick();
    await w.idle();
    expect(f.runs.get("run-1")).toMatchObject({ status: "completed", lease_until: null });
  });

  it("releases with a delay when a step must be retried later, and finishes on a later tick", async () => {
    const f = createFakeStore();
    let first = true;
    const m = model((req) => {
      if (agentOf(req) === "director_plan" && first) {
        first = false;
        return modelError("timeout");
      }
      return canned(req);
    });
    const w = createQueueWorker({ store: f.store, callModel: m.fn }, OPTS);
    await w.tick();
    await w.idle();
    expect(f.runs.get("run-1")).toMatchObject({ status: "running", lease_until: null, pauses: 1 });
    expect(f.runs.get("run-1")!.not_before).not.toBeNull();
    await w.tick();
    await w.idle();
    expect(m.requests).toHaveLength(1); // still delayed
    f.advance(31_000);
    await w.tick();
    await w.idle();
    expect(f.runs.get("run-1")!.status).toBe("completed");
  });

  it("releases a waiting run without holding it, and resumes it after answers", async () => {
    const f = createFakeStore();
    const m = model((req) =>
      agentOf(req) === "director_plan" ? okJson({ ...(cannedOutput("planner") as object), questions: ["Budget?"] }) : canned(req),
    );
    const w = createQueueWorker({ store: f.store, callModel: m.fn }, OPTS);
    await w.tick();
    await w.idle();
    expect(f.runs.get("run-1")).toMatchObject({ status: "waiting_for_input", lease_until: null, not_before: null });
    await w.tick();
    await w.idle();
    expect(m.requests).toHaveLength(1); // a waiting run is not claimed
    f.answer("run-1", ["5k"]);
    await w.tick();
    await w.idle();
    expect(f.runs.get("run-1")!.status).toBe("completed");
  });

  it("counts a crash when a pass throws and fails the run with worker_error after three", async () => {
    const f = createFakeStore();
    f.store.loadKnowledge = async () => {
      throw new Error("db down");
    };
    const lines: string[] = [];
    const w = createQueueWorker({ store: f.store, callModel: model(canned).fn }, { ...OPTS, log: (l) => lines.push(l) });
    for (let i = 0; i < 3; i++) {
      await w.tick();
      await w.idle();
      f.advance(31_000);
    }
    expect(f.runs.get("run-1")).toMatchObject({ status: "failed", error_code: "worker_error" });
    expect(lines.join("\n")).not.toContain("db down"); // only the error name is logged
  });

  it("never runs more than the concurrency limit at once, and at most 2 runs per agency", async () => {
    const runs = [
      makeRun({ id: "a1", agency_id: "A", created_at: "2026-11-23T00:00:01Z" }),
      makeRun({ id: "a2", agency_id: "A", created_at: "2026-11-23T00:00:02Z" }),
      makeRun({ id: "a3", agency_id: "A", created_at: "2026-11-23T00:00:03Z" }),
      makeRun({ id: "b1", agency_id: "B", created_at: "2026-11-23T00:00:04Z" }),
      makeRun({ id: "c1", agency_id: "C", created_at: "2026-11-23T00:00:05Z" }),
      makeRun({ id: "d1", agency_id: "D", created_at: "2026-11-23T00:00:06Z" }),
    ];
    const f = createFakeStore({ runs });
    const g = gate();
    const w = createQueueWorker({ store: f.store, callModel: model(async (req) => (await g.p, canned(req))).fn }, OPTS);
    await w.tick();
    const leased = [...f.runs.values()].filter((r) => r.lease_until).map((r) => r.id).sort();
    expect(leased).toEqual(["a1", "a2", "b1", "c1"]);
    await w.tick(); // full: claims nothing more
    expect([...f.runs.values()].filter((r) => r.lease_until)).toHaveLength(4);
    g.open();
    await w.idle();
    await w.tick();
    await w.idle();
    expect([...f.runs.values()].every((r) => r.status === "completed")).toBe(true);
  });

  it("renews the lease while a pass runs", async () => {
    const f = createFakeStore();
    const g = gate();
    const w = createQueueWorker(
      { store: f.store, callModel: model(async (req) => (await g.p, canned(req))).fn },
      { ...OPTS, renewEveryMs: 5 },
    );
    await w.tick();
    await new Promise((r) => setTimeout(r, 40));
    g.open();
    await w.idle();
    expect(f.renewals.length).toBeGreaterThanOrEqual(2);
    const n = f.renewals.length;
    await new Promise((r) => setTimeout(r, 20));
    expect(f.renewals.length).toBe(n); // renewing stops when the pass ends
  });

  it("processes a pending digest and stops at three attempts", async () => {
    const f = createFakeStore({
      runs: [],
      digests: [{ digestId: "g1", kind: "document", fileName: "a.txt", text: "Founded in 2015.", summary: null, preview: null }],
    });
    const m = model(() => modelError("rate_limited"));
    const w = createQueueWorker({ store: f.store, callModel: m.fn }, OPTS);
    for (let i = 0; i < 4; i++) {
      await w.tick();
      await w.idle();
      f.advance(31_000);
    }
    expect(m.requests).toHaveLength(3);
    expect(f.queue.get("g1")).toMatchObject({ status: "failed", attempts: 3 });
  });

  it("stop() halts passes at the next stage and gives the run back without counting a pause", async () => {
    const f = createFakeStore({ runs: [makeRun({ id: "r1" }), makeRun({ id: "r2", agency_id: "B" })] });
    const g = gate();
    const m = model(async (req) => (await g.p, canned(req)));
    const w = createQueueWorker({ store: f.store, callModel: m.fn }, { ...OPTS, runConcurrency: 1 });
    await w.tick();
    while (m.requests.length === 0) await new Promise((r) => setTimeout(r, 1)); // the plan call is running
    let stopped = false;
    const s = w.stop().then(() => (stopped = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(stopped).toBe(false); // the plan call is still in flight
    g.open();
    await s;
    expect(m.requests.map(agentOf)).toEqual(["director_plan"]); // no specialist started after stop
    expect(f.runs.get("r1")).toMatchObject({ status: "running", lease_until: null, lease_token: null, not_before: null, pauses: 0 });
    await w.tick();
    await w.idle();
    expect(f.runs.get("r2")!.status).toBe("queued");
  });

  it("a lost lease stops the pass at the next stage and leaves the run to its new holder", async () => {
    const f = createFakeStore();
    const g = gate();
    const m = model(async (req) => (await g.p, canned(req)));
    const w = createQueueWorker({ store: f.store, callModel: m.fn }, { ...OPTS, renewEveryMs: 5 });
    await w.tick();
    f.advance(200_000); // the lease (120 s) expires while the plan call runs
    await new Promise((r) => setTimeout(r, 20)); // a renewal reports the lease lost
    await f.store.claimRun(120); // another worker takes the run
    const holder = f.runs.get("run-1")!.lease_token;
    g.open();
    await w.idle();
    expect(m.requests.map(agentOf)).toEqual(["director_plan"]);
    expect(f.runs.get("run-1")).toMatchObject({ status: "running", lease_token: holder, pauses: 0, crashes: 0 });
  });

  it("a run claimed again while its own pass is alive adopts the new lease instead of starting a second pass", async () => {
    const f = createFakeStore();
    const g = gate();
    const m = model(async (req) => (await g.p, canned(req)));
    const w = createQueueWorker({ store: f.store, callModel: m.fn }, { ...OPTS, renewEveryMs: 5 });
    await w.tick();
    f.advance(200_000); // lease expired; this worker's next tick claims the same run
    await w.tick();
    await new Promise((r) => setTimeout(r, 20));
    g.open();
    await w.idle();
    expect(m.requests.filter((r) => agentOf(r) === "director_plan")).toHaveLength(1);
    expect(f.releases.filter((id) => id === "run-1")).toHaveLength(1); // one pass, one release
    expect(f.runs.get("run-1")).toMatchObject({ status: "completed", lease_until: null });
  });

  it("renews a digest lease while its model call runs", async () => {
    const f = createFakeStore({
      runs: [],
      digests: [{ digestId: "g1", kind: "document", fileName: "a.txt", text: "Founded in 2015.", summary: null, preview: null }],
    });
    const g = gate();
    const w = createQueueWorker(
      { store: f.store, callModel: model(async (req) => (await g.p, canned(req))).fn },
      { ...OPTS, renewEveryMs: 5 },
    );
    await w.tick();
    // Wait for the renewals themselves, not a fixed time: timers run late on a busy machine.
    const until = Date.now() + 3000;
    while (f.renewals.filter((id) => id === "g1").length < 2 && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
    g.open();
    await w.idle();
    expect(f.renewals.filter((id) => id === "g1").length).toBeGreaterThanOrEqual(2);
    expect(f.queue.get("g1")).toMatchObject({ status: "ok", leaseUntil: null });
  });

  describe("PDF exports", () => {
    it("asks for a PDF export on every tick, one at a time", async () => {
      const f = createFakeStore({ runs: [] });
      const g = gate();
      let calls = 0;
      const w = createQueueWorker(
        { store: f.store, callModel: model(canned).fn },
        { ...OPTS, pdf: { runOnce: async () => (calls++, await g.p, "ready") } },
      );
      await w.tick();
      await w.tick(); // the first export is still being made
      expect(calls).toBe(1);
      g.open();
      await w.idle();
      await w.tick();
      expect(calls).toBe(2);
      await w.idle();
    });

    it("never starts an export once the worker is stopping, and a failing export is logged, not thrown", async () => {
      const f = createFakeStore({ runs: [] });
      const lines: string[] = [];
      let calls = 0;
      const w = createQueueWorker(
        { store: f.store, callModel: model(canned).fn },
        {
          ...OPTS,
          log: (l) => lines.push(l),
          pdf: {
            runOnce: async () => {
              calls++;
              throw new TypeError("boom");
            },
          },
        },
      );
      await w.tick();
      await w.idle();
      expect(calls).toBe(1);
      expect(lines.join(" | ")).toContain("pdf export failed: TypeError");
      await w.stop();
      await w.tick();
      expect(calls).toBe(1);
    });

    it("does nothing about PDFs when none is configured", async () => {
      const f = createFakeStore({ runs: [] });
      const w = createQueueWorker({ store: f.store, callModel: model(canned).fn }, OPTS);
      await w.tick();
      await w.idle();
    });
  });
});

describe("queue worker housekeeping: Meta upkeep", () => {
  const meta = { appId: "app-1", appSecret: "app-secret-value", instagramAppId: "app-1", instagramAppSecret: "app-secret-value", fakeBaseUrl: null };
  const stale = (id: string) => ({
    id,
    clientId: `client-${id}`,
    platform: "instagram" as const,
    externalId: id,
    handle: id,
    status: "connected" as const,
    token: "old-token",
    metaUserId: `meta-${id}`,
    tokenExpiresAt: "2026-11-26T12:00:00Z",
    tokenRefreshedAt: "2026-11-20T12:00:00Z",
  });
  const refresh = async () => new Response(JSON.stringify({ access_token: "new-token", expires_in: 5_184_000 }));

  it("refreshes tokens and adds the counts to its log line", async () => {
    const f = createFakeStore({ runs: [], accounts: [stale("a1")], deletions: [{ id: "d1", signedRequest: "x.y" }] });
    const lines: string[] = [];
    const w = createQueueWorker(
      { store: f.store, callModel: model(canned).fn },
      { ...OPTS, log: (l) => lines.push(l), meta: { env: meta, fetch: refresh, now: () => new Date("2026-11-23T12:00:00Z") } },
    );
    await w.housekeeping();
    expect(f.accounts.get("a1")!.token).toBe("new-token");
    expect(f.deletions.get("d1")!.status).toBe("invalid");
    expect(lines.join("\n")).toContain("1 tokens refreshed, 0 expired, 0 Meta deletions, 1 invalid deletion requests, 0 unfinished Page choices cleared");
  });

  it("does nothing about Meta when it is not configured", async () => {
    const f = createFakeStore({ runs: [], accounts: [stale("a1")], deletions: [{ id: "d1", signedRequest: "x.y" }] });
    const w = createQueueWorker({ store: f.store, callModel: model(canned).fn }, OPTS);
    await w.housekeeping();
    expect(f.accounts.get("a1")!.token).toBe("old-token");
    expect(f.deletions.get("d1")!.status).toBe("pending");
  });

  it("still runs its other jobs, and logs the failure by name, when upkeep throws", async () => {
    const f = createFakeStore({ runs: [], digests: [{ digestId: "dg", kind: "document", fileName: "a.txt", text: "x", summary: null, preview: null }] });
    f.queue.get("dg")!.attempts = 3;
    f.store.claimMetaDeletions = async () => {
      throw new TypeError("secret-token-in-message");
    };
    const lines: string[] = [];
    const w = createQueueWorker(
      { store: f.store, callModel: model(canned).fn },
      { ...OPTS, log: (l) => lines.push(l), meta: { env: meta, fetch: refresh } },
    );
    await expect(w.housekeeping()).resolves.toBeUndefined();
    expect(f.queue.get("dg")!.status).toBe("failed");
    const out = lines.join("\n");
    expect(out).toContain("account upkeep failed: TypeError");
    expect(out).not.toContain("secret-token");
  });
});

describe("queue worker: approval previews", () => {
  const upkeep = async () => ({ expired: 0, cleaned: 0, orphans: 0 });
  const make = (approvals: Partial<NonNullable<QueueWorkerOptions["approvals"]>>, f = createFakeStore({ runs: [] }), o: Partial<QueueWorkerOptions> = {}) => {
    const lines: string[] = [];
    const w = createQueueWorker(
      { store: f.store, callModel: model(canned).fn },
      { ...OPTS, ...o, log: (l) => lines.push(l), approvals: { runOnce: async () => "none", cleanup: async () => 0, upkeep, ...approvals } },
    );
    return { w, f, lines };
  };

  it("copies one link at a time, and clears ended links beside it", async () => {
    const g = gate();
    let copies = 0;
    let cleanups = 0;
    const { w } = make({ runOnce: async () => (copies++, await g.p, "ready"), cleanup: async () => ++cleanups });
    await w.tick();
    await new Promise((r) => setTimeout(r, 1));
    await w.tick(); // the first copy is still running, the clean-up is not
    expect([copies, cleanups]).toEqual([1, 2]);
    g.open();
    await w.idle();
    await w.tick();
    expect(copies).toBe(2);
    await w.idle();
  });

  it("logs a failure by name, and starts nothing once stopping", async () => {
    let calls = 0;
    const boom = async () => {
      calls++;
      throw new TypeError("signed-secret");
    };
    const { w, lines } = make({ runOnce: boom, cleanup: boom });
    await w.tick();
    await w.idle();
    expect(lines.join(" | ")).toContain("approval previews failed: TypeError");
    expect(lines.join(" | ")).toContain("preview clean-up failed: TypeError");
    expect(lines.join(" | ")).not.toContain("secret");
    await w.stop();
    await w.tick();
    expect(calls).toBe(2);
  });

  it("runs the upkeep in housekeeping and reports what it did", async () => {
    const { w, lines } = make({ upkeep: async () => ({ expired: 1, cleaned: 2, orphans: 3 }) });
    await w.housekeeping();
    expect(lines.join("\n")).toContain("approvals upkeep: 1 links expired, 2 previews cleared, 3 orphan files removed");
  });

  it("does its other housekeeping when the approvals upkeep throws", async () => {
    const f = createFakeStore({ runs: [], digests: [{ digestId: "dg", kind: "document", fileName: "a.txt", text: "x", summary: null, preview: null }] });
    f.queue.get("dg")!.attempts = 3;
    const { w, lines } = make(
      {
        upkeep: async () => {
          throw new TypeError("signed-secret");
        },
      },
      f,
    );
    await expect(w.housekeeping()).resolves.toBeUndefined();
    expect(f.queue.get("dg")!.status).toBe("failed");
    expect(lines.join("\n")).toContain("approvals upkeep failed: TypeError");
    expect(lines.join("\n")).not.toContain("secret");
  });

  it("runs the approvals upkeep when the account upkeep throws", async () => {
    let ran = 0;
    const f = createFakeStore({ runs: [] });
    f.store.claimMetaDeletions = async () => {
      throw new TypeError("x");
    };
    const env = { appId: "a", appSecret: "s", instagramAppId: "a", instagramAppSecret: "s", fakeBaseUrl: null };
    const { w, lines } = make({ upkeep: async () => (ran++, upkeep()) }, f, { meta: { env } });
    await w.housekeeping();
    expect(lines.join("\n")).toContain("account upkeep failed: TypeError");
    expect(ran).toBe(1);
  });

  it("clears one batch of ended links at a time", async () => {
    const g = gate();
    let cleanups = 0;
    const { w } = make({ cleanup: async () => (cleanups++, await g.p, 0) });
    await w.tick();
    await w.tick();
    expect(cleanups).toBe(1);
    g.open();
    await w.idle();
    await w.tick();
    expect(cleanups).toBe(2);
    await w.idle();
  });

  it("stop() waits for the file being copied, then gives the link back before the next one", async () => {
    const g = gate();
    const calls: string[] = [];
    const store = {
      claim: async () => ({ linkId: "l", leaseToken: "t", attempt: 1, expiresAt: "2027-01-05T10:00:00Z", files: [{ id: "a", path: "one" }, { id: "b", path: "two" }] }),
      renew: async () => true,
      read: async (path: string) => (calls.push(`read ${path}`), await g.p, new TextEncoder().encode("%PDF-1.7\n%offer")),
      write: async () => void calls.push("write"),
      sign: async () => "/signed",
      finish: async () => (calls.push("finish"), true),
      fail: async (_job: unknown, retry: boolean, stopped?: boolean) => void calls.push(`fail ${retry} ${stopped}`),
    } as unknown as ApprovalStore;
    const { w } = make({ runOnce: (shouldStop) => runApprovalPreviews({ store, shouldStop }) });
    await w.tick();
    let stopped = false;
    const s = w.stop().then(() => (stopped = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(stopped).toBe(false); // the first file is still being copied
    g.open();
    await s;
    expect(calls).toEqual(["read one", "write", "fail false true"]);
  });
});
