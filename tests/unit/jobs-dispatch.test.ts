import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const trigger = vi.fn();
const completeToken = vi.fn();
vi.mock("@trigger.dev/sdk", () => ({
  tasks: { trigger: (...a: unknown[]) => trigger(...a) },
  wait: { completeToken: (...a: unknown[]) => completeToken(...a) },
}));

import { completeWait, dispatchDigest, dispatchRun } from "@/lib/jobs/dispatch";
import { assertLocalUrl } from "../../scripts/run-local-job";

const RUN = "11111111-1111-1111-1111-111111111111";
const AGENCY = "22222222-2222-2222-2222-222222222222";

beforeEach(() => {
  trigger.mockReset().mockResolvedValue({ id: "run_x" });
  completeToken.mockReset().mockResolvedValue({ success: true });
  vi.stubEnv("TRIGGER_SECRET_KEY", "");
  vi.stubEnv("JOBS_DISPATCH", "");
  vi.stubEnv("VERCEL", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("dispatch", () => {
  it("returns not_configured without TRIGGER_SECRET_KEY", async () => {
    expect(await dispatchRun(RUN, AGENCY)).toEqual({ ok: false, error: "not_configured" });
    expect(await dispatchDigest("d1")).toEqual({ ok: false, error: "not_configured" });
    expect(await completeWait("tok")).toEqual({ ok: false, error: "not_configured" });
    expect(trigger).not.toHaveBeenCalled();
  });

  it("skips Trigger when JOBS_DISPATCH=off and VERCEL is unset", async () => {
    vi.stubEnv("JOBS_DISPATCH", "off");
    expect(await dispatchRun(RUN, AGENCY)).toEqual({ ok: true });
    expect(await dispatchDigest("d1")).toEqual({ ok: true });
    expect(await completeWait("tok")).toEqual({ ok: true });
    expect(trigger).not.toHaveBeenCalled();
    expect(completeToken).not.toHaveBeenCalled();
  });

  it("ignores JOBS_DISPATCH=off on Vercel", async () => {
    vi.stubEnv("JOBS_DISPATCH", "off");
    vi.stubEnv("VERCEL", "1");
    expect(await dispatchRun(RUN, AGENCY)).toEqual({ ok: false, error: "not_configured" });
    vi.stubEnv("TRIGGER_SECRET_KEY", "tr_prod_x");
    expect(await dispatchRun(RUN, AGENCY)).toEqual({ ok: true });
    expect(trigger).toHaveBeenCalledTimes(1);
  });

  it("triggers run-deliverable with idempotencyKey = runId and concurrencyKey = agencyId", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", "tr_dev_x");
    expect(await dispatchRun(RUN, AGENCY)).toEqual({ ok: true });
    expect(trigger).toHaveBeenCalledWith("run-deliverable", { runId: RUN }, expect.objectContaining({ idempotencyKey: RUN, concurrencyKey: AGENCY }));
  });

  it("triggers digest-file and completes waits", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", "tr_dev_x");
    expect(await dispatchDigest("d1")).toEqual({ ok: true });
    expect(trigger).toHaveBeenCalledWith("digest-file", { digestId: "d1" }, expect.anything());
    expect(await completeWait("tok_1")).toEqual({ ok: true });
    expect(completeToken).toHaveBeenCalledWith("tok_1", { answered: true });
  });

  it("retries completing a wait before giving up", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", "tr_dev_x");
    completeToken.mockRejectedValueOnce(new Error("blip")).mockRejectedValueOnce(new Error("blip"));
    expect(await completeWait("tok_2")).toEqual({ ok: true });
    expect(completeToken).toHaveBeenCalledTimes(3);
    completeToken.mockReset().mockRejectedValue(new Error("down"));
    expect(await completeWait("tok_3")).toEqual({ ok: false, error: "dispatch_failed" });
    expect(completeToken).toHaveBeenCalledTimes(3);
  });

  it("reports dispatch_failed when Trigger throws, without leaking the error", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", "tr_dev_secret");
    trigger.mockRejectedValue(new Error("boom tr_dev_secret"));
    const r = await dispatchRun(RUN, AGENCY);
    expect(r).toEqual({ ok: false, error: "dispatch_failed" });
    expect(JSON.stringify(r)).not.toContain("tr_dev_secret");
  });

  it("rejects malformed ids without calling Trigger", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", "tr_dev_x");
    expect(await dispatchRun("not-a-uuid", AGENCY)).toEqual({ ok: false, error: "dispatch_failed" });
    expect(trigger).not.toHaveBeenCalled();
  });
});

describe("local runner", () => {
  it("local runner refuses a non-local Supabase URL", () => {
    expect(() => assertLocalUrl("https://abc.supabase.co")).toThrow();
    expect(() => assertLocalUrl("http://127.0.0.1.evil.com:55321")).toThrow();
    expect(() => assertLocalUrl("not a url")).toThrow();
    expect(() => assertLocalUrl("http://127.0.0.1:55321")).not.toThrow();
    expect(() => assertLocalUrl("http://localhost:55321")).not.toThrow();
  });
});
