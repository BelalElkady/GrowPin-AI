import { describe, expect, it } from "vitest";
import { type PreviewRow, waitForPreview } from "../../e2e/wait-previews";

const row = (o: Partial<PreviewRow> = {}): PreviewRow => ({ status: "ready", ended: false, cleared: false, delayed: false, ...o });
// Reads the next state after each run of the worker.
function run(...rows: (PreviewRow | null)[]) {
  let i = -1;
  let drains = 0;
  return {
    drains: () => drains,
    wait: async () =>
      waitForPreview({
        drain: () => void drains++,
        read: () => rows[Math.min(++i, rows.length - 1)]!,
        timeoutMs: 200,
        pauseMs: 5,
      }),
  };
}

describe("waitForPreview", () => {
  it.each([
    ["ready", row()],
    ["failed", row({ status: "failed" })],
    ["retry", row({ status: "queued", delayed: true })],
    ["ready", row({ ended: true, cleared: true })],
  ])("reports %s after one run, without waiting", async (state, r) => {
    const f = run(r);
    expect(await f.wait()).toBe(state);
    expect(f.drains()).toBe(1);
  });

  it("waits while another process has the link, then reports how it went", async () => {
    const f = run(row({ status: "running" }), row({ status: "queued" }), row());
    expect(await f.wait()).toBe("ready");
    expect(f.drains()).toBe(3);
  });

  it("waits for an ended link to be cleared", async () => {
    const f = run(row({ ended: true }), row({ ended: true, cleared: true }));
    expect(await f.wait()).toBe("ready");
  });

  it("fails with the state it was left in when the link does not settle", async () => {
    await expect(run(row({ status: "running" })).wait()).rejects.toThrow("did not settle: still running");
    await expect(run(row({ ended: true })).wait()).rejects.toThrow("ended, not yet cleared");
    await expect(run(null).wait()).rejects.toThrow("no such link");
  });
});
