import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { MetaEnv } from "@/lib/meta/env";
import { accountsUpkeep } from "@/worker/core/accounts-upkeep";
import { createFakeStore, type FakeAccount } from "./worker-fake-store";

const ENV: MetaEnv = { appId: "app-1", appSecret: "app-secret-value", loginConfigId: null, fakeBaseUrl: null, testAgencies: null };
const NOW = new Date("2026-11-23T12:00:00Z");

function sign(payload: object, secret = ENV.appSecret): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${createHmac("sha256", secret).update(body).digest("base64url")}.${body}`;
}

const account = (id: string, over: Partial<FakeAccount> = {}): FakeAccount => ({
  id,
  clientId: `client-${id}`,
  platform: "instagram",
  externalId: `ext-${id}`,
  handle: id,
  status: "connected",
  token: `old-token-${id}`,
  metaUserId: `meta-${id}`,
  tokenExpiresAt: null,
  ...over,
});

const run = (f: ReturnType<typeof createFakeStore>, env: MetaEnv | null = ENV) => accountsUpkeep({ store: f.store, env });

describe("accountsUpkeep: deletion requests", () => {
  it("deletes the accounts of a validly signed request's Meta user and counts them", async () => {
    const f = createFakeStore({
      accounts: [
        account("a1", { metaUserId: "meta-77" }),
        account("a2", { metaUserId: "meta-77", platform: "facebook" }),
        account("a3", { metaUserId: "meta-other" }),
      ],
      deletions: [{ id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-77" }) }],
    });
    const r = await run(f);
    expect(r).toEqual({ deletions: 2, invalid: 0, choices: 0 });
    expect([...f.accounts.keys()]).toEqual(["a3"]);
    expect(f.deletions.get("d1")!.status).toBe("done");
  });

  it("finishes a forged request as invalid and deletes nothing", async () => {
    const f = createFakeStore({
      accounts: [account("a1", { metaUserId: "meta-77" })],
      deletions: [
        { id: "forged", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-77" }, "not-the-secret") },
        { id: "junk", signedRequest: "x.y" },
      ],
    });
    const r = await run(f);
    expect(r.deletions).toBe(0);
    expect(r.invalid).toBe(2);
    expect(f.deletions.get("forged")!.status).toBe("invalid");
    expect(f.deletions.get("junk")!.status).toBe("invalid");
    expect(f.accounts.has("a1")).toBe(true);
  });

  it("does not count a verified request for a user with no accounts as invalid", async () => {
    const f = createFakeStore({ deletions: [{ id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "nobody" }) }] });
    const r = await run(f);
    expect(r).toMatchObject({ deletions: 0, invalid: 0 });
    expect(f.deletions.get("d1")!.status).toBe("done");
  });

  it("handles at most 20 pending requests in one run", async () => {
    const f = createFakeStore({
      deletions: Array.from({ length: 25 }, (_, i) => ({ id: `d${i}`, signedRequest: "x.y" })),
    });
    await run(f);
    expect([...f.deletions.values()].filter((d) => d.status === "invalid")).toHaveLength(20);
  });

  it("goes on with the other requests when one fails", async () => {
    const f = createFakeStore({
      accounts: [account("a2", { metaUserId: "meta-2" })],
      deletions: [
        { id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-1" }) },
        { id: "d2", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-2" }) },
      ],
    });
    const finish = f.store.finishMetaDeletion;
    f.store.finishMetaDeletion = async (id, user) => {
      if (id === "d1") throw new Error("database down");
      return finish(id, user);
    };
    const r = await run(f);
    expect(r.deletions).toBe(1);
    expect(f.accounts.size).toBe(0);
  });
});

describe("accountsUpkeep: the app secret the database checks requests with", () => {
  it("is given every run, before the requests are read", async () => {
    const f = createFakeStore({});
    const claim = f.store.claimMetaDeletions;
    let known: string | null = null;
    f.store.claimMetaDeletions = async (limit) => {
      known = f.metaSecret;
      return claim(limit);
    };
    await run(f);
    expect(known).toBe(ENV.appSecret);
  });

  it("does not stop the deletions when it cannot be stored", async () => {
    const f = createFakeStore({
      accounts: [account("a1")],
      deletions: [{ id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-a1" }) }],
    });
    f.store.setMetaSecret = async () => {
      throw new Error("database down");
    };
    expect((await run(f)).deletions).toBe(1);
  });

  it("is not given without a Meta env", async () => {
    const f = createFakeStore({});
    await run(f, null);
    expect(f.metaSecret).toBeNull();
  });
});

describe("accountsUpkeep: Page choices nobody finished", () => {
  const choices = [
    { id: "old", expiresAt: new Date(NOW.getTime() - 60_000).toISOString() },
    { id: "live", expiresAt: new Date(NOW.getTime() + 60_000).toISOString() },
  ];

  it("clears the expired ones every run, counts them, and leaves the live ones", async () => {
    const f = createFakeStore({ choices });
    const r = await run(f);
    expect(r.choices).toBe(1);
    expect([...f.choices.keys()]).toEqual(["live"]);
    expect((await run(f)).choices).toBe(0);
  });

  it("clears them even when Meta is not configured any more", async () => {
    const f = createFakeStore({ choices });
    await run(f, null);
    expect([...f.choices.keys()]).toEqual(["live"]);
  });

  it("does not stop the deletions when it fails", async () => {
    const f = createFakeStore({
      choices,
      accounts: [account("a1")],
      deletions: [{ id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-a1" }) }],
    });
    f.store.clearExpiredChoices = async () => {
      throw new Error("database down");
    };
    const r = await run(f);
    expect(r).toMatchObject({ deletions: 1, choices: 0 });
  });
});

describe("accountsUpkeep: without Meta", () => {
  it("does nothing and reads nothing when there is no Meta env", async () => {
    const f = createFakeStore({
      accounts: [account("a1")],
      deletions: [{ id: "d1", signedRequest: "x.y" }],
    });
    expect(await run(f, null)).toEqual({ deletions: 0, invalid: 0, choices: 0 });
    expect(f.deletions.get("d1")!.status).toBe("pending");
    expect(f.accounts.get("a1")!.token).toBe("old-token-a1");
  });
});
