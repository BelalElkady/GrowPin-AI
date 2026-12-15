import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { MetaEnv } from "@/lib/meta/env";
import type { Fetch } from "@/lib/meta/oauth";
import { accountsUpkeep } from "@/worker/core/accounts-upkeep";
import { createFakeStore, type FakeAccount } from "./worker-fake-store";

const ENV: MetaEnv = { appId: "app-1", appSecret: "app-secret-value", instagramAppId: "app-1", instagramAppSecret: "app-secret-value", fakeBaseUrl: null };
const NOW = new Date("2026-11-23T12:00:00Z");
const DAY = 86_400_000;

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
  tokenExpiresAt: new Date(NOW.getTime() + 5 * DAY).toISOString(),
  tokenRefreshedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(),
  ...over,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function fakeFetch(reply: (url: string) => Response | Promise<Response>) {
  const urls: string[] = [];
  const fn: Fetch = async (url) => {
    urls.push(url);
    return reply(url);
  };
  return { fn, urls };
}

const refreshOk = () => json({ access_token: "new-token", token_type: "bearer", expires_in: 5_184_000 });
const run = (f: ReturnType<typeof createFakeStore>, fetch: Fetch, env: MetaEnv | null = ENV) =>
  accountsUpkeep({ store: f.store, env, fetch, now: () => NOW });

describe("accountsUpkeep: token refresh", () => {
  it("refreshes a token that is old enough and close to expiry, and stores the new one", async () => {
    const f = createFakeStore({ accounts: [account("a1")] });
    const net = fakeFetch(refreshOk);
    const r = await run(f, net.fn);
    expect(r).toEqual({ refreshed: 1, expired: 0, deletions: 0, invalid: 0, choices: 0 });
    expect(net.urls).toHaveLength(1);
    const url = new URL(net.urls[0]);
    expect(url.origin + url.pathname).toBe("https://graph.instagram.com/refresh_access_token");
    expect(url.searchParams.get("grant_type")).toBe("ig_refresh_token");
    expect(url.searchParams.get("access_token")).toBe("old-token-a1");
    expect(url.searchParams.get("client_secret")).toBeNull();
    expect(f.accounts.get("a1")).toMatchObject({
      token: "new-token",
      status: "connected",
      tokenExpiresAt: new Date(NOW.getTime() + 5_184_000 * 1000).toISOString(),
    });
  });

  it("leaves a token that is fresh, far from expiry, from Facebook or already expired alone", async () => {
    const f = createFakeStore({
      accounts: [
        account("recent", { tokenRefreshedAt: new Date(NOW.getTime() - 3_600_000).toISOString() }),
        account("far", { tokenExpiresAt: new Date(NOW.getTime() + 30 * DAY).toISOString() }),
        account("page", { platform: "facebook", tokenExpiresAt: null }),
        account("gone", { status: "expired" }),
      ],
    });
    const net = fakeFetch(refreshOk);
    expect(await run(f, net.fn)).toEqual({ refreshed: 0, expired: 0, deletions: 0, invalid: 0, choices: 0 });
    expect(net.urls).toHaveLength(0);
  });

  it("marks the account expired when Meta rejects the token (code 190), and goes on with the others", async () => {
    const f = createFakeStore({ accounts: [account("bad"), account("good")] });
    const net = fakeFetch((url) =>
      url.includes("old-token-bad") ? json({ error: { code: 190, message: "Invalid OAuth access token" } }, 400) : refreshOk(),
    );
    const r = await run(f, net.fn);
    expect(r).toEqual({ refreshed: 1, expired: 1, deletions: 0, invalid: 0, choices: 0 });
    expect(f.expired).toEqual(["bad"]);
    expect(f.accounts.get("bad")!.token).toBe("old-token-bad");
    expect(f.accounts.get("good")!.token).toBe("new-token");
  });

  it("skips an account whose refresh fails for another reason, without expiring it", async () => {
    const f = createFakeStore({ accounts: [account("a1"), account("a2")] });
    let n = 0;
    const net = fakeFetch(() => (++n === 1 ? json({}, 500) : refreshOk()));
    const r = await run(f, net.fn);
    expect(r).toEqual({ refreshed: 1, expired: 0, deletions: 0, invalid: 0, choices: 0 });
    expect(f.expired).toEqual([]);
  });

  it("does not leak the token or the app secret when a refresh fails", async () => {
    const f = createFakeStore({ accounts: [account("a1")] });
    const spy: string[] = [];
    const net = fakeFetch(() => {
      throw new Error("socket closed for https://graph.instagram.com/refresh_access_token?access_token=old-token-a1");
    });
    const origError = console.error;
    const origLog = console.log;
    console.error = (...a: unknown[]) => spy.push(a.join(" "));
    console.log = (...a: unknown[]) => spy.push(a.join(" "));
    try {
      await expect(run(f, net.fn)).resolves.toEqual({ refreshed: 0, expired: 0, deletions: 0, invalid: 0, choices: 0 });
    } finally {
      console.error = origError;
      console.log = origLog;
    }
    expect(spy.join("\n")).not.toMatch(/old-token|app-secret/);
  });
});

describe("accountsUpkeep: deletion requests", () => {
  it("deletes the accounts of a validly signed request's Meta user and counts them", async () => {
    const f = createFakeStore({
      accounts: [
        account("a1", { metaUserId: "meta-77", tokenExpiresAt: null }),
        account("a2", { metaUserId: "meta-77", platform: "facebook", tokenExpiresAt: null }),
        account("a3", { metaUserId: "meta-other", tokenExpiresAt: null }),
      ],
      deletions: [{ id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-77" }) }],
    });
    const r = await run(f, fakeFetch(refreshOk).fn);
    expect(r).toEqual({ refreshed: 0, expired: 0, deletions: 2, invalid: 0, choices: 0 });
    expect([...f.accounts.keys()]).toEqual(["a3"]);
    expect(f.deletions.get("d1")!.status).toBe("done");
  });

  it("finishes a forged request as invalid and deletes nothing", async () => {
    const f = createFakeStore({
      accounts: [account("a1", { metaUserId: "meta-77", tokenExpiresAt: null })],
      deletions: [
        { id: "forged", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-77" }, "not-the-secret") },
        { id: "junk", signedRequest: "x.y" },
      ],
    });
    const r = await run(f, fakeFetch(refreshOk).fn);
    expect(r.deletions).toBe(0);
    expect(r.invalid).toBe(2);
    expect(f.deletions.get("forged")!.status).toBe("invalid");
    expect(f.deletions.get("junk")!.status).toBe("invalid");
    expect(f.accounts.has("a1")).toBe(true);
  });

  it("does not count a verified request for a user with no accounts as invalid", async () => {
    const f = createFakeStore({ deletions: [{ id: "d1", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "nobody" }) }] });
    const r = await run(f, fakeFetch(refreshOk).fn);
    expect(r).toMatchObject({ deletions: 0, invalid: 0 });
    expect(f.deletions.get("d1")!.status).toBe("done");
  });

  it("verifies a request signed with the Instagram app's secret when Instagram has its own", async () => {
    const f = createFakeStore({
      accounts: [account("a1", { metaUserId: "meta-77", tokenExpiresAt: null })],
      deletions: [
        { id: "ig", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-77" }, "ig-secret") },
        { id: "forged", signedRequest: sign({ algorithm: "HMAC-SHA256", user_id: "meta-77" }, "third-secret") },
      ],
    });
    const env: MetaEnv = { ...ENV, instagramAppId: "ig-app", instagramAppSecret: "ig-secret" };
    const r = await run(f, fakeFetch(refreshOk).fn, env);
    expect(r).toMatchObject({ deletions: 1, invalid: 1 });
    expect(f.deletions.get("ig")!.status).toBe("done");
    expect(f.deletions.get("forged")!.status).toBe("invalid");
  });

  it("handles at most 20 pending requests in one run", async () => {
    const f = createFakeStore({
      deletions: Array.from({ length: 25 }, (_, i) => ({ id: `d${i}`, signedRequest: "x.y" })),
    });
    await run(f, fakeFetch(refreshOk).fn);
    expect([...f.deletions.values()].filter((d) => d.status === "invalid")).toHaveLength(20);
  });

  it("goes on with the other requests when one fails", async () => {
    const f = createFakeStore({
      accounts: [account("a2", { metaUserId: "meta-2", tokenExpiresAt: null })],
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
    const r = await run(f, fakeFetch(refreshOk).fn);
    expect(r.deletions).toBe(1);
    expect(f.accounts.size).toBe(0);
  });
});

describe("accountsUpkeep: Page choices nobody finished", () => {
  const choices = [
    { id: "old", expiresAt: new Date(NOW.getTime() - 60_000).toISOString() },
    { id: "live", expiresAt: new Date(NOW.getTime() + 60_000).toISOString() },
  ];

  it("clears the expired ones every run, counts them, and leaves the live ones", async () => {
    const f = createFakeStore({ choices });
    const r = await run(f, fakeFetch(refreshOk).fn);
    expect(r.choices).toBe(1);
    expect([...f.choices.keys()]).toEqual(["live"]);
    expect((await run(f, fakeFetch(refreshOk).fn)).choices).toBe(0);
  });

  it("clears them even when Meta is not configured any more", async () => {
    const f = createFakeStore({ choices });
    await run(f, fakeFetch(refreshOk).fn, null);
    expect([...f.choices.keys()]).toEqual(["live"]);
  });

  it("does not stop the deletions and refreshes when it fails", async () => {
    const f = createFakeStore({ choices, accounts: [account("a1")] });
    f.store.clearExpiredChoices = async () => {
      throw new Error("database down");
    };
    const r = await run(f, fakeFetch(refreshOk).fn);
    expect(r).toMatchObject({ refreshed: 1, choices: 0 });
  });
});

describe("accountsUpkeep: without Meta", () => {
  it("does nothing and reads nothing when there is no Meta env", async () => {
    const f = createFakeStore({
      accounts: [account("a1")],
      deletions: [{ id: "d1", signedRequest: "x.y" }],
    });
    const net = fakeFetch(refreshOk);
    expect(await run(f, net.fn, null)).toEqual({ refreshed: 0, expired: 0, deletions: 0, invalid: 0, choices: 0 });
    expect(net.urls).toHaveLength(0);
    expect(f.deletions.get("d1")!.status).toBe("pending");
    expect(f.accounts.get("a1")!.token).toBe("old-token-a1");
  });
});
