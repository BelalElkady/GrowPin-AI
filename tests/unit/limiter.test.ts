import { describe, expect, it } from "vitest";
import { createLimiter } from "@/lib/files/limiter";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("createLimiter", () => {
  it("never runs more than `max` jobs at once and runs every queued job", async () => {
    const limiter = createLimiter(2, 100);
    let running = 0;
    let peak = 0;
    const job = async () => {
      running++;
      peak = Math.max(peak, running);
      await sleep(20);
      running--;
      return "done";
    };
    const results = await Promise.all(Array.from({ length: 8 }, () => limiter.run(job, 5_000)));
    expect(peak).toBe(2);
    expect(results.every((r) => r.ran && r.value === "done")).toBe(true);
    expect(limiter.active).toBe(0);
    expect(limiter.queued).toBe(0);
  });

  it("gives up on a job that waits longer than the wait limit, without leaking a slot", async () => {
    const limiter = createLimiter(1, 100);
    const slow = limiter.run(() => sleep(150), 5_000);
    const impatient = await limiter.run(async () => "never", 30);
    expect(impatient).toEqual({ ran: false });
    expect(limiter.queued).toBe(0);
    await slow;
    expect(limiter.active).toBe(0);
    // The slot is free again.
    expect(await limiter.run(async () => 1, 30)).toEqual({ ran: true, value: 1 });
  });

  it("refuses at once when the queue is full", async () => {
    const limiter = createLimiter(1, 2);
    const first = limiter.run(() => sleep(80), 5_000);
    const q1 = limiter.run(async () => "q1", 5_000);
    const q2 = limiter.run(async () => "q2", 5_000);
    expect(await limiter.run(async () => "q3", 5_000)).toEqual({ ran: false });
    await Promise.all([first, q1, q2]);
    expect(limiter.active).toBe(0);
  });

  it("frees the slot when a job throws", async () => {
    const limiter = createLimiter(1, 10);
    await expect(
      limiter.run(async () => {
        throw new Error("boom");
      }, 100),
    ).rejects.toThrow("boom");
    expect(limiter.active).toBe(0);
    expect(await limiter.run(async () => "ok", 100)).toEqual({ ran: true, value: "ok" });
  });
});
