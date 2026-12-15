import { afterEach, describe, expect, it, vi } from "vitest";
import { META_GRAPH_VERSION } from "@/lib/meta/endpoints";
import type { MetaEnv } from "@/lib/meta/env";
import {
  authorizeUrl,
  encodeState,
  exchangeFacebookCode,
  exchangeInstagramCode,
  instagramProfile,
  MetaError,
  metaError,
  readState,
  type Fetch,
} from "@/lib/meta/oauth";

const env: MetaEnv = { appId: "app-1", appSecret: "secret-1", instagramAppId: "app-1", instagramAppSecret: "secret-1", fakeBaseUrl: null };
// A deployment whose Instagram login has its own app id and secret.
const split: MetaEnv = { ...env, instagramAppId: "ig-app-9", instagramAppSecret: "ig-secret-9" };
const AGENCY = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const state = { nonce: "n-123", agencyId: AGENCY, clientId: CLIENT, platform: "instagram", locale: "ar" } as const;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

// Scripted fetch: answers with the queued responses in order and records the calls.
function script(...responses: Response[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected call to ${url}`);
    return next;
  };
  return { f, calls };
}

afterEach(() => vi.useRealTimers());

describe("state", () => {
  it("round-trips through the cookie nonce", () => {
    expect(readState(encodeState(state), "n-123")).toEqual(state);
  });

  it("is null for a different nonce or no cookie", () => {
    expect(readState(encodeState(state), "other")).toBeNull();
    expect(readState(encodeState(state), undefined)).toBeNull();
    expect(readState(encodeState(state), "")).toBeNull();
  });

  it("is null for a missing or unparseable value", () => {
    expect(readState(null, "n-123")).toBeNull();
    expect(readState("!!!not base64!!!", "n-123")).toBeNull();
    expect(readState(Buffer.from("not json").toString("base64url"), "n-123")).toBeNull();
  });

  it("is null for a non-uuid client or agency", () => {
    expect(readState(encodeState({ ...state, clientId: "client-1" }), "n-123")).toBeNull();
    expect(readState(encodeState({ ...state, agencyId: "nope" }), "n-123")).toBeNull();
  });

  it("is null for an unknown platform or locale", () => {
    expect(readState(encodeState({ ...state, platform: "tiktok" as never }), "n-123")).toBeNull();
    expect(readState(encodeState({ ...state, locale: "fr" as never }), "n-123")).toBeNull();
  });
});

describe("authorizeUrl", () => {
  it("builds the Instagram URL with its scopes", () => {
    const url = new URL(authorizeUrl(env, "instagram", "https://gp.test/api/meta/callback/instagram", "st"));
    expect(url.host).toBe("www.instagram.com");
    expect(url.pathname).toBe("/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("app-1");
    expect(url.searchParams.get("redirect_uri")).toBe("https://gp.test/api/meta/callback/instagram");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_insights");
    expect(url.searchParams.get("state")).toBe("st");
  });

  it("builds the Facebook URL with its scopes", () => {
    const url = new URL(authorizeUrl(env, "facebook", "https://gp.test/api/meta/callback/facebook", "st"));
    expect(url.host).toBe("www.facebook.com");
    expect(url.pathname).toBe(`/${META_GRAPH_VERSION}/dialog/oauth`);
    expect(url.searchParams.get("client_id")).toBe("app-1");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,read_insights");
    expect(url.searchParams.get("state")).toBe("st");
  });

  it("goes through the fake base URL when set", () => {
    const fake = { ...env, fakeBaseUrl: "http://127.0.0.1:4010" };
    expect(authorizeUrl(fake, "instagram", "http://x/cb", "st")).toMatch(
      /^http:\/\/127\.0\.0\.1:4010\/www\.instagram\.com\/oauth\/authorize\?/,
    );
  });
});

describe("exchangeInstagramCode", () => {
  it("runs the short-lived then the long-lived exchange", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
    const { f, calls } = script(
      json({ access_token: "short", user_id: "17841400000000000" }),
      json({ access_token: "long", token_type: "bearer", expires_in: 5_184_000 }),
    );
    const out = await exchangeInstagramCode(env, "the-code", "https://gp.test/cb", f);
    expect(out).toEqual({ token: "long", expiresAt: "2027-02-13T10:00:00.000Z", userId: "17841400000000000" });

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://api.instagram.com/oauth/access_token");
    expect(calls[0].init?.method).toBe("POST");
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("client_id")).toBe("app-1");
    expect(form.get("client_secret")).toBe("secret-1");
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("redirect_uri")).toBe("https://gp.test/cb");
    expect(form.get("code")).toBe("the-code");

    const second = new URL(calls[1].url);
    expect(second.origin + second.pathname).toBe("https://graph.instagram.com/access_token");
    expect(second.searchParams.get("grant_type")).toBe("ig_exchange_token");
    expect(second.searchParams.get("client_secret")).toBe("secret-1");
    expect(second.searchParams.get("access_token")).toBe("short");
  });

  it("throws a token MetaError when Meta answers 190", async () => {
    const { f } = script(json({ error: { code: 190, message: "bad" } }, 400));
    await expect(exchangeInstagramCode(env, "c", "https://gp.test/cb", f)).rejects.toMatchObject({
      name: "MetaError",
      kind: "token",
    });
  });
});

describe("instagramProfile", () => {
  it("reads the profile fields", async () => {
    const { f, calls } = script(json({ user_id: "178", username: "acme", name: "Acme", account_type: "BUSINESS" }));
    await expect(instagramProfile(env, "tok", f)).resolves.toEqual({
      userId: "178",
      username: "acme",
      name: "Acme",
      accountType: "BUSINESS",
    });
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe(`https://graph.instagram.com/${META_GRAPH_VERSION}/me`);
    expect(url.searchParams.get("fields")).toBe("user_id,username,name,account_type");
    expect(url.searchParams.get("access_token")).toBe("tok");
  });

  it("gives a null name when there is none", async () => {
    const { f } = script(json({ user_id: "178", username: "acme", account_type: "MEDIA_CREATOR" }));
    expect((await instagramProfile(env, "tok", f)).name).toBeNull();
  });
});

describe("exchangeFacebookCode", () => {
  it("returns the user token and the pages with their tokens", async () => {
    const { f, calls } = script(
      json({ access_token: "short-user" }),
      json({ access_token: "long-user" }),
      json({ id: "meta-user-1" }),
      json({
        data: [
          { id: "p1", name: "Page One", access_token: "pt1" },
          { id: "p2", name: "Page Two", access_token: "pt2" },
        ],
      }),
    );
    const out = await exchangeFacebookCode(env, "the-code", "https://gp.test/cb", f);
    expect(out).toEqual({
      userToken: "long-user",
      metaUserId: "meta-user-1",
      pages: [
        { id: "p1", name: "Page One", token: "pt1" },
        { id: "p2", name: "Page Two", token: "pt2" },
      ],
    });

    expect(calls).toHaveLength(4);
    const first = new URL(calls[0].url);
    expect(first.pathname).toBe(`/${META_GRAPH_VERSION}/oauth/access_token`);
    expect(first.searchParams.get("code")).toBe("the-code");
    expect(first.searchParams.get("redirect_uri")).toBe("https://gp.test/cb");
    const second = new URL(calls[1].url);
    expect(second.searchParams.get("grant_type")).toBe("fb_exchange_token");
    expect(second.searchParams.get("fb_exchange_token")).toBe("short-user");
    const third = new URL(calls[2].url);
    expect(third.pathname).toBe(`/${META_GRAPH_VERSION}/me`);
    expect(third.searchParams.get("access_token")).toBe("long-user");
    const fourth = new URL(calls[3].url);
    expect(fourth.pathname).toBe(`/${META_GRAPH_VERSION}/me/accounts`);
    expect(fourth.searchParams.get("fields")).toBe("id,name,access_token");
    expect(fourth.searchParams.get("access_token")).toBe("long-user");
  });

  it("throws a rate_limit MetaError on code 4", async () => {
    const { f } = script(json({ error: { code: 4 } }, 400));
    await expect(exchangeFacebookCode(env, "c", "https://gp.test/cb", f)).rejects.toMatchObject({
      name: "MetaError",
      kind: "rate_limit",
    });
  });

  it("throws a token MetaError on code 190", async () => {
    const { f } = script(json({ error: { code: 190 } }, 400));
    const err = await exchangeFacebookCode(env, "c", "https://gp.test/cb", f).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaError);
    expect((err as MetaError).kind).toBe("token");
  });
});

describe("exchangeFacebookCode paging", () => {
  const page = (ids: string[], next?: string) =>
    json({
      data: ids.map((id) => ({ id, name: `Page ${id}`, access_token: `pt-${id}` })),
      ...(next ? { paging: { next } } : {}),
    });
  const head = () => [json({ access_token: "short" }), json({ access_token: "long" }), json({ id: "u" })];

  it("asks for 100 per page and combines two pages in order", async () => {
    const next = "https://graph.facebook.com/v25.0/me/accounts?limit=100&after=CURSOR&access_token=long";
    const { f, calls } = script(...head(), page(["p1", "p2"], next), page(["p3"]));
    const out = await exchangeFacebookCode(env, "c", "https://gp.test/cb", f);
    expect(out.pages.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(new URL(calls[3].url).searchParams.get("limit")).toBe("100");
    expect(calls).toHaveLength(5);
    expect(calls[4].url).toBe(next);
  });

  it("follows a next link under the fake base URL", async () => {
    const fake = { ...env, fakeBaseUrl: "http://127.0.0.1:4010" };
    const next = "http://127.0.0.1:4010/graph.facebook.com/v25.0/me/accounts?after=X";
    const { f, calls } = script(...head(), page(["p1"], next), page(["p2"]));
    const out = await exchangeFacebookCode(fake, "c", "https://gp.test/cb", f);
    expect(out.pages.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(calls[4].url).toBe(next);
  });

  it("does not fetch a next link that points at another host", async () => {
    const { f, calls } = script(...head(), page(["p1"], "https://evil.example/me/accounts?after=X"));
    const out = await exchangeFacebookCode(env, "c", "https://gp.test/cb", f);
    expect(out.pages.map((p) => p.id)).toEqual(["p1"]);
    expect(calls).toHaveLength(4);
  });

  it("stops after 5 pages", async () => {
    const next = "https://graph.facebook.com/v25.0/me/accounts?after=X";
    const { f, calls } = script(
      ...head(),
      ...["a", "b", "c", "d", "e", "f", "g"].map((id) => page([id], next)),
    );
    const out = await exchangeFacebookCode(env, "c", "https://gp.test/cb", f);
    expect(out.pages.map((p) => p.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(calls).toHaveLength(3 + 5);
  });
});

describe("the app secret never leaks from a failed exchange", () => {
  const redirect = "https://gp.test/cb";

  // What a log line or a serialised error would show: message, name, kind and every own property.
  function exposed(err: unknown): string {
    expect(err).toBeInstanceOf(MetaError);
    const e = err as MetaError;
    return JSON.stringify({ ...Object.fromEntries(Object.entries(e)), message: e.message, name: e.name, cause: e.cause });
  }
  function expectClean(err: unknown) {
    const text = exposed(err);
    expect(text).not.toContain(env.appSecret);
    expect(text).not.toContain("client_secret");
  }

  const leakyUrl = `https://graph.facebook.com/x?client_secret=${env.appSecret}`;
  const failures: [string, () => Response | Promise<Response>, string][] = [
    ["a fetch that throws", () => Promise.reject(new Error(`getaddrinfo failed for ${leakyUrl}`)), "unavailable"],
    ["a 2xx answer that is not JSON", () => new Response("<html>ok</html>", { status: 200 }), "unavailable"],
    ["a 2xx answer with the wrong shape", () => json({ unexpected: true }), "unavailable"],
    [
      "a 400 body that contains the secret",
      () => json({ error: { code: 1, message: `bad client_secret=${env.appSecret}`, fbtrace_id: env.appSecret } }, 400),
      "unavailable",
    ],
    ["a 190 body that contains the secret", () => json({ error: { code: 190, message: env.appSecret } }, 400), "token"],
    ["a rate limit", () => json({ error: { code: 4, message: env.appSecret } }, 400), "rate_limit"],
  ];

  for (const [name, respond, kind] of failures) {
    it(`instagram, first call: ${name}`, async () => {
      const f: Fetch = async () => respond();
      const err = await exchangeInstagramCode(env, "c", redirect, f).catch((e: unknown) => e);
      expectClean(err);
      expect((err as MetaError).kind).toBe(kind);
    });

    it(`instagram, long-lived call: ${name}`, async () => {
      let n = 0;
      const f: Fetch = async () => (n++ === 0 ? json({ access_token: "short", user_id: "1" }) : respond());
      const err = await exchangeInstagramCode(env, "c", redirect, f).catch((e: unknown) => e);
      expectClean(err);
      expect((err as MetaError).kind).toBe(kind);
    });

    for (const step of [0, 1, 2, 3]) {
      it(`facebook, call ${step + 1}: ${name}`, async () => {
        const good = [{ access_token: "short" }, { access_token: "long" }, { id: "u" }];
        let n = 0;
        const f: Fetch = async () => (n < step ? json(good[n++]) : respond());
        const err = await exchangeFacebookCode(env, "c", redirect, f).catch((e: unknown) => e);
        expectClean(err);
        expect((err as MetaError).kind).toBe(kind);
      });
    }
  }
});

describe("metaError", () => {
  it("maps the Graph error codes", () => {
    expect(metaError(400, { error: { code: 190 } }).kind).toBe("token");
    for (const code of [4, 17, 32, 613]) expect(metaError(400, { error: { code } }).kind).toBe("rate_limit");
  });

  it("maps HTTP 404 to not_found and anything else to unavailable", () => {
    expect(metaError(404, null).kind).toBe("not_found");
    expect(metaError(500, { error: { code: 1 } }).kind).toBe("unavailable");
    expect(metaError(400, "garbage").kind).toBe("unavailable");
  });
});

describe("Instagram login with its own app id and secret", () => {
  it("authorizes Instagram with the Instagram app id and Facebook with the main one", () => {
    expect(new URL(authorizeUrl(split, "instagram", "https://gp.test/cb", "st")).searchParams.get("client_id")).toBe("ig-app-9");
    expect(new URL(authorizeUrl(split, "facebook", "https://gp.test/cb", "st")).searchParams.get("client_id")).toBe("app-1");
  });

  it("exchanges an Instagram code (both steps) with the Instagram pair, and never the main secret", async () => {
    const { f, calls } = script(
      json({ access_token: "short", user_id: "1" }),
      json({ access_token: "long", token_type: "bearer", expires_in: 5_184_000 }),
    );
    await exchangeInstagramCode(split, "code", "https://gp.test/cb", f);
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("client_id")).toBe("ig-app-9");
    expect(form.get("client_secret")).toBe("ig-secret-9");
    expect(new URL(calls[1].url).searchParams.get("client_secret")).toBe("ig-secret-9");
    expect(JSON.stringify(calls)).not.toContain("secret-1");
  });

  it("exchanges a Facebook code with the main pair, and never the Instagram secret", async () => {
    const { f, calls } = script(json({ access_token: "s" }), json({ access_token: "l" }), json({ id: "9" }), json({ data: [] }));
    await exchangeFacebookCode(split, "code", "https://gp.test/cb", f);
    for (const c of calls.slice(0, 2)) {
      const q = new URL(c.url).searchParams;
      expect(q.get("client_id")).toBe("app-1");
      expect(q.get("client_secret")).toBe("secret-1");
    }
    expect(JSON.stringify(calls)).not.toContain("ig-secret-9");
  });
});
