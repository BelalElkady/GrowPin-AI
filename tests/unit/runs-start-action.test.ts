import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const dispatchRun = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/jobs/dispatch", () => ({ dispatchRun: (...a: unknown[]) => dispatchRun(...a), completeWait: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc,
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { agency_id: "22222222-2222-2222-2222-222222222222" } }) };
      return q;
    },
  }),
}));

import { startRunAction } from "@/lib/runs/actions";

const CLIENT = "11111111-1111-1111-1111-111111111111";
const RUN = "33333333-3333-3333-3333-333333333333";
const input = { typeKey: "lead_gen_90", language: "en", brief: "Grow", requested: [] };

beforeEach(() => {
  rpc.mockReset().mockImplementation(async (fn: string) => (fn === "start_run" ? { data: RUN, error: null } : { data: null, error: null }));
  dispatchRun.mockReset();
});

describe("startRunAction", () => {
  it("returns the run id when the worker accepted it", async () => {
    dispatchRun.mockResolvedValue({ ok: true });
    expect(await startRunAction("en", CLIENT, input)).toEqual({ ok: true, data: { runId: RUN } });
  });

  it("cancels the run and reports jobs_unavailable when it cannot be handed to the worker", async () => {
    dispatchRun.mockResolvedValue({ ok: false, error: "not_configured" });
    expect(await startRunAction("en", CLIENT, input)).toEqual({ ok: false, error: "jobs_unavailable" });
    expect(rpc).toHaveBeenCalledWith("cancel_run", { _run: RUN });
  });
});
