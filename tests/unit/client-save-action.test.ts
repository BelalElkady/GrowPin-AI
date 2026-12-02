import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const updateRows = vi.fn();
let user: { id: string } | null = { id: "u1" };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
    from: () => ({
      update: (row: unknown) => ({
        eq: () => ({ select: async () => updateRows(row) }),
      }),
    }),
  }),
}));

import { saveClientInputsAction } from "@/lib/knowledge/actions";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const fact = (field: string, value: unknown) => ({ field, value, source: "client_provided" as const, sourceRef: null });

beforeEach(() => {
  user = { id: "u1" };
  rpc.mockReset().mockResolvedValue({ error: null });
  updateRows.mockReset().mockResolvedValue({ data: [{ id: CLIENT, agency_id: "a1" }], error: null });
});

describe("saveClientInputsAction", () => {
  it("writes the details and every changed fact in one call", async () => {
    const res = await saveClientInputsAction("en", CLIENT, {
      details: { name: "Nile", website: "" },
      facts: [fact("industry", "Food"), fact("company", "Meals")],
    });
    expect(res).toEqual({ ok: true, data: { errors: {} } });
    expect(updateRows).toHaveBeenCalledWith({ name: "Nile", website: null });
    expect(rpc.mock.calls.map((c) => [c[0], c[1]._field])).toEqual([
      ["set_client_fact", "industry"],
      ["set_client_fact", "company"],
    ]);
  });

  it("leaves the details alone when they did not change", async () => {
    await saveClientInputsAction("en", CLIENT, { details: null, facts: [fact("industry", "Food")] });
    expect(updateRows).not.toHaveBeenCalled();
  });

  it("reports each input that failed and still saves the others", async () => {
    updateRows.mockResolvedValue({ data: [], error: null });
    rpc.mockImplementation(async (_n: string, a: { _field: string }) => ({
      error: a._field === "company" ? { message: "GP:not_found" } : null,
    }));
    const res = await saveClientInputsAction("en", CLIENT, {
      details: { name: "Nile", website: "" },
      facts: [fact("industry", ""), fact("company", "Meals"), fact("objectives", "Grow")],
    });
    expect(res).toEqual({ ok: true, data: { errors: { details: "not_allowed", industry: "invalid_input", company: "not_found" } } });
    expect(rpc.mock.calls.map((c) => c[1]._field)).toEqual(["company", "objectives"]);
  });

  it("refuses a signed-out caller, a bad id, or an unknown field before writing", async () => {
    user = null;
    expect(await saveClientInputsAction("en", CLIENT, { details: null, facts: [] })).toEqual({ ok: false, error: "not_authenticated" });
    user = { id: "u1" };
    expect(await saveClientInputsAction("en", "nope", { details: null, facts: [] })).toEqual({ ok: false, error: "invalid_input" });
    expect(await saveClientInputsAction("en", CLIENT, { details: null, facts: [fact("evil", "x")] })).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
