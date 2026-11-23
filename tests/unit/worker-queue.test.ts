import { describe, expect, it } from "vitest";
import type { ModelRequest, ModelResult } from "@/lib/ai/openrouter";
import { cannedOutput } from "@/lib/ai/schemas";
import { createQueueWorker } from "@/worker/core/queue-worker";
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

  it("stop() waits for in-flight passes and claims nothing new", async () => {
    const f = createFakeStore({ runs: [makeRun({ id: "r1" }), makeRun({ id: "r2", agency_id: "B" })] });
    const g = gate();
    const w = createQueueWorker({ store: f.store, callModel: model(async (req) => (await g.p, canned(req))).fn }, { ...OPTS, runConcurrency: 1 });
    await w.tick();
    let stopped = false;
    const s = w.stop().then(() => (stopped = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(stopped).toBe(false);
    g.open();
    await s;
    expect(f.runs.get("r1")!.status).toBe("completed");
    await w.tick();
    await w.idle();
    expect(f.runs.get("r2")!.status).toBe("queued");
  });
});
