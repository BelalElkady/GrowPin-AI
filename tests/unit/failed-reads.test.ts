import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data: unknown; count?: number | null; error: { message: string; code?: string } | null };
let result: Result;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => {
    const query: unknown = new Proxy(
      {},
      { get: (_, key) => (key === "then" ? (resolve: (r: Result) => void) => resolve(result) : () => query) },
    );
    return { from: () => query, rpc: () => query, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } };
  },
}));

const { listActiveSpecialists, listDeliverableTypes, listReports } = await import("@/lib/runs/queries");
const { getMembership, getMyAgencies } = await import("@/lib/agency/queries");
const { listClients } = await import("@/lib/clients/queries");
const { getBrandKit } = await import("@/lib/brand/queries");

const id = "00000000-0000-0000-0000-000000000001";

beforeEach(() => {
  result = { data: null, error: { message: "boom" } };
});

// Each of these once came back empty when the read failed, and the page showed that as the truth.
describe("a failed read", () => {
  it.each([
    ["deliverable types", () => listDeliverableTypes()],
    ["specialists", () => listActiveSpecialists()],
    ["reports", () => listReports(id, 1)],
    ["agencies", () => getMyAgencies()],
    ["membership", () => getMembership(id)],
    ["projects", () => listClients(id)],
    ["brand kit", () => getBrandKit(id)],
  ])("of %s throws", async (_, read) => {
    await expect(read()).rejects.toThrow("boom");
  });

  it("is not a list that is empty", async () => {
    result = { data: [], error: null };
    await expect(listDeliverableTypes()).resolves.toEqual([]);
  });

  it("is not a page past the end of a list", async () => {
    result = { data: null, count: null, error: { message: "Requested range not satisfiable", code: "PGRST103" } };
    await expect(listReports(id, 99)).resolves.toEqual({ rows: [], total: 0 });
  });
});
