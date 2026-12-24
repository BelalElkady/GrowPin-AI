import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc }) }));

import { odooOrigin } from "@/lib/systems/address";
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

  it("connects an Odoo with its address alone, and an end date only when there is one", async () => {
    const odoo = { address: " sahel.odoo.com/web?db=x ", database: " sahel ", login: " growpin@sahel.com ", expiresOn: "" };
    expect(await connectSystemAction("en", { clientId: ID, provider: "odoo", key: "k", odoo })).toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenLastCalledWith("connect_client_system", {
      _client: ID, _provider: "odoo", _address: "https://sahel.odoo.com", _database: "sahel", _login: "growpin@sahel.com", _key: "k", _expires_on: null,
    });
    const later = new Date(Date.now() + 80 * 86_400_000).toISOString().slice(0, 10);
    await connectSystemAction("en", { clientId: ID, provider: "odoo", key: "k", odoo: { ...odoo, expiresOn: later } });
    expect(rpc).toHaveBeenLastCalledWith("connect_client_system", expect.objectContaining({ _expires_on: later }));
    // HubSpot gets none of it, whatever is sent.
    await connectSystemAction("en", { clientId: ID, provider: "hubspot", key: "k", odoo });
    expect(rpc).toHaveBeenLastCalledWith("connect_client_system", expect.objectContaining({ _address: null, _database: null, _login: null, _expires_on: null }));
  });

  it("refuses an Odoo with something missing or wrong, without asking the database", async () => {
    const good = { address: "https://sahel.odoo.com", database: "sahel", login: "a@b.com", expiresOn: "" };
    const today = new Date().toISOString().slice(0, 10);
    for (const over of [{ address: "" }, { address: "http://sahel.odoo.com" }, { address: "https://10.0.0.5" }, { database: " " }, { database: "قاعدة" }, { database: "a b" }, { login: "" }, { login: "a\nb" }, { expiresOn: today }, { expiresOn: "2020-01-01" }, { expiresOn: "2099-02-31" }, { expiresOn: "soon" }])
      expect(await connectSystemAction("en", { clientId: ID, provider: "odoo", key: "k", odoo: { ...good, ...over } }), JSON.stringify(over)).toEqual({ ok: false, error: "invalid_input" });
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

describe("odooOrigin", () => {
  it("keeps the site of an address, and refuses what is no public https site", () => {
    for (const a of ["sahel.odoo.com", "https://sahel.odoo.com/odoo/crm?x=1#y", "HTTPS://Sahel.odoo.com/"]) expect(odooOrigin(a), a).toBe("https://sahel.odoo.com");
    for (const a of ["", "two words", "http://sahel.odoo.com", "ftp://sahel.odoo.com", "https://127.0.0.1", "https://a:b@sahel.odoo.com", "sahel.odoo.com:8069"]) expect(odooOrigin(a), a).toBeNull();
  });
});
