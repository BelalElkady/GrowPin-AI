import { beforeEach, describe, expect, it, vi } from "vitest";

const readSite = vi.fn();
const rpc = vi.fn();
let latest: { fetched_at: string }[] = [];
let user: { id: string } | null = { id: "u1" };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/website/read-site", () => ({ readSite: (u: string) => readSite(u) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({ limit: async () => ({ data: latest, error: null }) }),
        }),
      }),
    }),
  }),
}));

import { readWebsiteAction } from "@/lib/website/actions";

const CLIENT = "11111111-1111-4111-8111-111111111111";
let canEdit = true;

beforeEach(() => {
  readSite.mockReset();
  rpc.mockReset();
  latest = [];
  user = { id: "u1" };
  canEdit = true;
  readSite.mockResolvedValue({ ok: true, pages: [{ url: "https://a.test/", fetchedAt: "x" }], text: "hello" });
  rpc.mockImplementation(async (name: string) =>
    name === "can_edit_client"
      ? { data: canEdit, error: null }
      : { data: "snap-1", error: null },
  );
});

describe("readWebsiteAction authorization and rate limit", () => {
  it("never fetches for a caller who cannot edit the client", async () => {
    canEdit = false;
    latest = [];
    const res = await readWebsiteAction("en", CLIENT, "https://a.test/");
    expect(res).toEqual({ ok: false, error: "not_allowed" });
    expect(readSite).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalledWith("record_website_snapshot", expect.anything());
  });

  it("never fetches for a signed-out caller", async () => {
    user = null;
    const res = await readWebsiteAction("en", CLIENT, "https://a.test/");
    expect(res).toEqual({ ok: false, error: "not_authenticated" });
    expect(readSite).not.toHaveBeenCalled();
  });

  it("does not fetch inside the cooldown", async () => {
    latest = [{ fetched_at: new Date(Date.now() - 5_000).toISOString() }];
    const res = await readWebsiteAction("en", CLIENT, "https://a.test/");
    expect(res).toEqual({ ok: false, error: "rate_limited" });
    expect(readSite).not.toHaveBeenCalled();
  });

  it("fetches exactly once outside the cooldown and records the result", async () => {
    latest = [{ fetched_at: new Date(Date.now() - 31_000).toISOString() }];
    const res = await readWebsiteAction("en", CLIENT, "https://a.test/");
    expect(res).toEqual({ ok: true, data: { snapshotId: "snap-1" } });
    expect(readSite).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("record_website_snapshot", expect.objectContaining({ _status: "ok" }));
  });
});
