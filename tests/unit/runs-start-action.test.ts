import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc,
    from: () => {
      throw new Error("the start action reads no tables");
    },
  }),
}));

import { startRunAction } from "@/lib/runs/actions";

const CLIENT = "11111111-1111-1111-1111-111111111111";
const RUN = "33333333-3333-3333-3333-333333333333";
const input = { typeKey: "lead_gen_90", language: "en", brief: "Grow", requested: [] };

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: RUN, error: null });
});

describe("startRunAction", () => {
  it("starts a run with start_run only; the worker picks it up from the queue", async () => {
    expect(await startRunAction("en", CLIENT, input)).toEqual({ ok: true, data: { runId: RUN } });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("start_run", expect.objectContaining({ _client: CLIENT, _type: "lead_gen_90" }));
  });

  it("maps a refused start to its error code", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "GP:not_allowed" } });
    expect(await startRunAction("en", CLIENT, input)).toEqual({ ok: false, error: "not_allowed" });
  });
});
