import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc }) }));

import { connectSystemAction, disconnectSystemAction, refreshSystemAction } from "@/lib/systems/actions";

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: ID, error: null });
});

describe("connecting a system", () => {
  it("trims the key, stores it and never gives it back", async () => {
    const res = await connectSystemAction("en", { clientId: ID, provider: "hubspot", key: "  pat-secret\n" });
    expect(res).toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenCalledWith("connect_client_system", expect.objectContaining({ _client: ID, _provider: "hubspot", _key: "pat-secret", _address: null, _login: null }));
  });

  it("refuses what cannot be a key, a system that is not offered and a bad id, without asking the database", async () => {
    for (const input of [
      { clientId: ID, provider: "hubspot", key: "  " },
      { clientId: ID, provider: "hubspot", key: "two words" },
      { clientId: ID, provider: "hubspot", key: "x".repeat(4097) },
      { clientId: ID, provider: "hubspot", key: null },
      { clientId: ID, provider: "odoo", key: "k" },
      { clientId: "x", provider: "hubspot", key: "k" },
    ])
      expect(await connectSystemAction("en", input as never)).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes on why the database refused", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "GP:rate_limited" } });
    expect(await refreshSystemAction("en", ID)).toEqual({ ok: false, error: "rate_limited" });
    rpc.mockResolvedValue({ data: null, error: { message: "GP:not_allowed" } });
    expect(await disconnectSystemAction("en", ID)).toEqual({ ok: false, error: "not_allowed" });
    expect(await disconnectSystemAction("en", "x")).toEqual({ ok: false, error: "invalid_input" });
  });
});
