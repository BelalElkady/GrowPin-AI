import { beforeEach, describe, expect, it, vi } from "vitest";

const readSite = vi.fn();
const rpc = vi.fn();
let latest: { fetched_at: string }[] = [];
let user: { id: string } | null = { id: "u1" };

const later: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({ after: (f: () => Promise<void>) => later.push(f) }));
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
          maybeSingle: async () => ({ data: { url: "https://a.test/" }, error: null }),
        }),
      }),
    }),
  }),
}));

import { readWebsiteAction, startWebsiteFillAction } from "@/lib/website/actions";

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

describe("startWebsiteFillAction", () => {
  let started: { data: boolean | null; error: { message: string } | null };
  beforeEach(() => {
    later.length = 0;
    started = { data: true, error: null };
    rpc.mockImplementation(async (name: string) => (name === "start_website_read" ? started : { data: "id-1", error: null }));
  });

  it("answers at once, then reads the site and asks for the answers in the person's language", async () => {
    expect(await startWebsiteFillAction("ar", CLIENT)).toEqual({ ok: true, data: { started: true } });
    expect(readSite).not.toHaveBeenCalled();
    await later[0]();
    expect(readSite).toHaveBeenCalledWith("https://a.test/");
    expect(rpc).toHaveBeenLastCalledWith("request_website_answers", { _snapshot: "id-1", _language: "ar" });
  });

  it("reads nothing when the database says no", async () => {
    started = { data: false, error: null };
    expect(await startWebsiteFillAction("en", CLIENT)).toEqual({ ok: true, data: { started: false } });
    started = { data: null, error: { message: "GP:not_allowed" } };
    expect(await startWebsiteFillAction("en", CLIENT)).toEqual({ ok: false, error: "not_allowed" });
    user = null;
    expect(await startWebsiteFillAction("en", CLIENT)).toEqual({ ok: false, error: "not_authenticated" });
    expect(later).toHaveLength(0);
  });

  it("asks for no answers when the site could not be read", async () => {
    readSite.mockResolvedValue({ ok: false, error: "no_text" });
    await startWebsiteFillAction("en", CLIENT);
    await later[0]();
    expect(rpc).toHaveBeenCalledWith("record_website_snapshot", expect.objectContaining({ _status: "failed", _error: "no_text" }));
    expect(rpc).not.toHaveBeenCalledWith("request_website_answers", expect.anything());
  });
});
