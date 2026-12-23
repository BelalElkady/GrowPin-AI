import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
let user: { id: string } | null = { id: "u1" };

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
  }),
}));

vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
vi.stubEnv("VERCEL", "");
vi.stubEnv("GROWPIN_PRODUCTION", "");

import { GET as callback } from "@/app/api/meta/callback/[platform]/route";
import { GET as connect } from "@/app/api/meta/connect/route";
import { POST as dataDeletion } from "@/app/api/meta/data-deletion/route";
import { encodeState } from "@/lib/meta/oauth";

const SITE = "http://localhost:3000";
const AGENCY = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const CLIENT_PAGE = `${SITE}/ar/app/${AGENCY}/projects/${CLIENT}`;

const fetchMock = vi.fn();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

// Answers Meta's endpoints by path, like the e2e fake server does.
function meta(routes: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => {
    const path = new URL(url).pathname;
    const hit = Object.entries(routes).find(([suffix]) => path.endsWith(suffix));
    if (!hit) throw new Error(`unexpected call to ${path}`);
    return json(hit[1]);
  });
}

function callbackRequest(platform: "instagram" | "facebook", o: { nonce: string; cookie?: string; query?: string }) {
  const state = encodeState({ nonce: o.nonce, agencyId: AGENCY, clientId: CLIENT, platform, locale: "ar" });
  const url = `${SITE}/api/meta/callback/${platform}?${o.query ?? "code=the-code"}&state=${state}`;
  const headers = o.cookie === undefined ? undefined : { cookie: `gp_meta_state=${o.cookie}` };
  return callback(new NextRequest(url, { headers }), { params: Promise.resolve({ platform }) });
}

// The state cookie is cleared (Max-Age=0) on the cookie's own path.
function expectCookieCleared(res: Response) {
  const cookie = res.headers.get("set-cookie") ?? "";
  expect(cookie).toMatch(/gp_meta_state=;/);
  expect(cookie).toMatch(/Max-Age=0/);
  expect(cookie).toMatch(/Path=\/api\/meta/);
}

beforeEach(() => {
  user = { id: "u1" };
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("META_APP_ID", "app-1");
  vi.stubEnv("META_APP_SECRET", "secret-1");
  vi.stubEnv("META_FAKE_BASE_URL", "");
});

describe("GET /api/meta/connect", () => {
  const connectRequest = (platform = "instagram") =>
    connect(new NextRequest(`${SITE}/api/meta/connect?agency=${AGENCY}&client=${CLIENT}&platform=${platform}&locale=ar`));

  it("sets the state cookie and sends the person to Meta's sign-in", async () => {
    const res = await connectRequest();
    expect(rpc).toHaveBeenCalledWith("can_edit_client", { _client: CLIENT });
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    const location = new URL(res.headers.get("location")!);
    expect(location.origin + location.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe("app-1");
    expect(location.searchParams.get("redirect_uri")).toBe(`${SITE}/api/meta/callback/instagram`);
    expect(location.toString()).not.toContain("secret-1");

    const cookie = res.headers.get("set-cookie") ?? "";
    const nonce = /gp_meta_state=([^;]+)/.exec(cookie)?.[1];
    expect(nonce).toMatch(/^[0-9a-f-]{36}$/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\/api\/meta/);
    expect(cookie).toMatch(/Max-Age=600/);
    // The site is http://localhost, so the cookie cannot be Secure there.
    expect(cookie).not.toMatch(/Secure/i);
    const state = JSON.parse(Buffer.from(location.searchParams.get("state")!, "base64url").toString("utf8"));
    expect(state).toEqual({ nonce, agencyId: AGENCY, clientId: CLIENT, platform: "instagram", locale: "ar", from: "profile" });
  });

  it("sends Facebook to the Facebook dialog with its own callback", async () => {
    const res = await connectRequest("facebook");
    const location = new URL(res.headers.get("location")!);
    expect(location.hostname).toBe("www.facebook.com");
    expect(location.searchParams.get("redirect_uri")).toBe(`${SITE}/api/meta/callback/facebook`);
  });

  it("sends a signed-out person to sign in, back to the client page", async () => {
    user = null;
    const res = await connectRequest();
    expect(res.headers.get("location")).toBe(
      `${SITE}/ar/sign-in?next=${encodeURIComponent(`/ar/app/${AGENCY}/projects/${CLIENT}`)}`,
    );
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refuses someone who cannot edit the client, with no cookie", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const res = await connectRequest();
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refuses when the Meta app is not configured", async () => {
    vi.stubEnv("META_APP_SECRET", "");
    const res = await connectRequest();
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
  });
});

describe("GET /api/meta/callback/[platform]", () => {
  it("gives `state` for a cookie that does not match, and calls neither Meta nor the database", async () => {
    const res = await callbackRequest("instagram", { nonce: "nonce-a", cookie: "nonce-b" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=state#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expectCookieCleared(res);
  });

  it("gives `state` when the cookie is missing", async () => {
    const res = await callbackRequest("instagram", { nonce: "nonce-a" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=state#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives `denied` when the person cancelled at Meta", async () => {
    const res = await callbackRequest("instagram", { nonce: "n1", cookie: "n1", query: "error=access_denied" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=denied#client-accounts`);
    expect(fetchMock).not.toHaveBeenCalled();
    expectCookieCleared(res);
  });

  const instagram = (accountType: string) =>
    meta({
      "/oauth/access_token": { access_token: "short", user_id: 1789 },
      "/access_token": { access_token: "ig-long", expires_in: 5_184_000 },
      "/me": { user_id: "1789", username: "niledental", name: "Nile Dental", account_type: accountType },
    });

  it("refuses an Instagram personal account and stores nothing", async () => {
    instagram("PERSONAL");
    const res = await callbackRequest("instagram", { nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=personal_account#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
    expectCookieCleared(res);
  });

  it("stores an Instagram business account and returns to the client page", async () => {
    instagram("BUSINESS");
    rpc.mockResolvedValue({ data: "acc-1", error: null });
    const res = await callbackRequest("instagram", { nonce: "n1", cookie: "n1" });
    expect(rpc).toHaveBeenCalledWith("connect_client_account", {
      _client: CLIENT,
      _platform: "instagram",
      _external_id: "1789",
      _handle: "niledental",
      _display_name: "Nile Dental",
      _meta_user_id: "1789",
      _token: "ig-long",
      _expires_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile#client-accounts`);
    expect(res.headers.get("location")).not.toContain("ig-long");
    expectCookieCleared(res);
  });

  it("maps a refusal from the database to `not_allowed`", async () => {
    instagram("MEDIA_CREATOR");
    rpc.mockResolvedValue({ data: null, error: { message: "GP:not_allowed" } });
    const res = await callbackRequest("instagram", { nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
  });

  it("gives `exchange_failed` when Meta refuses the code", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 100 } }, 400));
    const res = await callbackRequest("instagram", { nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=exchange_failed#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
  });

  const facebook = (pages: { id: string; name: string; access_token: string }[]) =>
    meta({
      "/oauth/access_token": { access_token: "fb-token" },
      "/me/accounts": { data: pages },
      "/me": { id: "fbuser" },
    });

  it("stages a choice when the person manages two Pages, and sends them to choose", async () => {
    facebook([
      { id: "101", name: "Nile Dental", access_token: "page-1" },
      { id: "102", name: "Nile Dental Kids", access_token: "page-2" },
    ]);
    rpc.mockResolvedValue({ data: "33333333-3333-4333-8333-333333333333", error: null });
    const res = await callbackRequest("facebook", { nonce: "n1", cookie: "n1" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("stage_page_choice", {
      _client: CLIENT,
      _meta_user_id: "fbuser",
      _pages: [
        { id: "101", name: "Nile Dental", token: "page-1" },
        { id: "102", name: "Nile Dental Kids", token: "page-2" },
      ],
    });
    expect(res.headers.get("location")).toBe(
      `${CLIENT_PAGE}/accounts/choose?choice=33333333-3333-4333-8333-333333333333`,
    );
    expect(res.headers.get("location")).not.toContain("page-");
    expectCookieCleared(res);
  });

  it("connects the one Page directly, with no expiry", async () => {
    facebook([{ id: "101", name: "Nile Dental", access_token: "page-1" }]);
    rpc.mockResolvedValue({ data: "acc-1", error: null });
    const res = await callbackRequest("facebook", { nonce: "n1", cookie: "n1" });
    expect(rpc).toHaveBeenCalledWith("connect_client_account", {
      _client: CLIENT,
      _platform: "facebook",
      _external_id: "101",
      _handle: "Nile Dental",
      _display_name: "Nile Dental",
      _meta_user_id: "fbuser",
      _token: "page-1",
      _expires_at: null,
    });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile#client-accounts`);
  });

  it("gives `no_page` when the person manages no Page", async () => {
    facebook([]);
    const res = await callbackRequest("facebook", { nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=no_page#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/meta/data-deletion", () => {
  const signedBy = (secret: string, payload: object = { algorithm: "HMAC-SHA256", user_id: "17841400000000000" }) => {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${createHmac("sha256", secret).update(body).digest("base64url")}.${body}`;
  };
  const post = (signed?: string) =>
    dataDeletion(
      new NextRequest(`${SITE}/api/meta/data-deletion`, {
        method: "POST",
        body: signed === undefined ? new URLSearchParams() : new URLSearchParams({ signed_request: signed }),
      }),
    );

  it("files a request signed with the app secret and answers with the status page and code", async () => {
    rpc.mockResolvedValue({ data: "abc123def456", error: null });
    const signed = signedBy("secret-1");
    const res = await post(signed);
    expect(rpc).toHaveBeenCalledWith("request_meta_deletion", { _signed_request: signed });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      url: `${SITE}/en/meta/deletion/abc123def456`,
      confirmation_code: "abc123def456",
    });
  });

  it("files a request signed with the Instagram app's secret when Instagram has its own", async () => {
    vi.stubEnv("META_INSTAGRAM_APP_ID", "ig-app");
    vi.stubEnv("META_INSTAGRAM_APP_SECRET", "ig-secret");
    rpc.mockResolvedValue({ data: "abc123def456", error: null });
    expect((await post(signedBy("ig-secret"))).status).toBe(200);
    expect((await post(signedBy("secret-1"))).status).toBe(200);
    expect((await post(signedBy("a-third-secret"))).status).toBe(400);
    vi.stubEnv("META_INSTAGRAM_APP_ID", "");
    vi.stubEnv("META_INSTAGRAM_APP_SECRET", "");
  });

  it("files nothing for a request that is not validly signed (400)", async () => {
    for (const signed of [
      "sig.payload",
      signedBy("not-the-secret"),
      signedBy("secret-1", { algorithm: "HMAC-SHA1", user_id: "1" }),
      signedBy("secret-1", { algorithm: "HMAC-SHA256" }),
      "no-dot",
    ]) {
      const res = await post(signed);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_request" });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers 503 and files nothing when Meta is not set up", async () => {
    vi.stubEnv("META_APP_SECRET", "");
    const res = await post(signedBy("secret-1"));
    expect(res.status).toBe(503);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a request with no signed_request", async () => {
    const res = await post();
    expect(res.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
