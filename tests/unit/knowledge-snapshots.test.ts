import { describe, expect, it, vi } from "vitest";

type Call = { table: string; eq: [string, unknown][]; inIds?: string[]; limit?: number };
const calls: Call[] = [];
const OLD = "22222222-2222-4222-8222-222222222222";
const CLIENT = "11111111-1111-4111-8111-111111111111";

function builder(table: string) {
  const call: Call = { table, eq: [] };
  calls.push(call);
  const b: Record<string, unknown> = {};
  const self = () => b;
  b.select = self;
  b.order = self;
  b.eq = (c: string, v: unknown) => (call.eq.push([c, v]), b);
  b.in = (_c: string, ids: string[]) => ((call.inIds = ids), b);
  b.limit = (n: number) => ((call.limit = n), b);
  b.then = (res: (v: unknown) => void) => {
    let data: unknown[] = [];
    if (table === "client_facts")
      data = [{ field: "company", value: "x", source: "from_website", source_ref: { snapshot_id: OLD }, updated_at: "t", contributed_by: "u" }];
    if (table === "website_snapshots" && call.inIds) data = [{ id: OLD, url: "https://old.test/", fetched_at: "t" }];
    return Promise.resolve({ data, error: null }).then(res);
  };
  return b;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ from: builder }),
}));

import { getClientKnowledge } from "@/lib/knowledge/queries";

describe("getClientKnowledge snapshots", () => {
  it("filters to ok before the limit and resolves an older cited snapshot", async () => {
    const k = await getClientKnowledge(CLIENT);
    const picker = calls.find(
      (c) => c.table === "website_snapshots" && c.limit === 20,
    );
    expect(picker?.eq).toContainEqual(["status", "ok"]);
    expect(k.snapshots.map((s) => s.id)).toContain(OLD);
    expect(k.snapshots.find((s) => s.id === OLD)?.url).toBe("https://old.test/");
  });
});
