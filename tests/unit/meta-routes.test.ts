import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
let user: { id: string } | null = { id: "u1" };
// The agency the client really belongs to, whatever an address says.
let clientAgency: string | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: clientAgency && { agency_id: clientAgency } }) }) }) }),
  }),
}));

vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
vi.stubEnv("GROWPIN_PRODUCTION", "");

import { GET as callback } from "@/app/api/meta/callback/facebook/route";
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

function callbackRequest(o: { nonce: string; cookie?: string; query?: string; from?: "calendar" }) {
  const state = encodeState({ nonce: o.nonce, agencyId: AGENCY, clientId: CLIENT, locale: "ar", from: o.from });
  const url = `${SITE}/api/meta/callback/facebook?${o.query ?? "code=the-code"}&state=${state}`;
  const headers = o.cookie === undefined ? undefined : { cookie: `gp_meta_state=${o.cookie}` };
  return callback(new NextRequest(url, { headers }));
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
  clientAgency = AGENCY;
  vi.stubEnv("META_TEST_AGENCIES", "");
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("META_APP_ID", "app-1");
  vi.stubEnv("META_APP_SECRET", "secret-1");
  vi.stubEnv("META_FAKE_BASE_URL", "");
});

describe("GET /api/meta/connect", () => {
  const connectRequest = (extra = "") =>
    connect(new NextRequest(`${SITE}/api/meta/connect?agency=${AGENCY}&client=${CLIENT}&locale=ar${extra}`));

  it("sets the state cookie and sends the person to Meta's sign-in", async () => {
    const res = await connectRequest();
    expect(rpc).toHaveBeenCalledWith("can_edit_client", { _client: CLIENT });
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    const location = new URL(res.headers.get("location")!);
    expect(location.origin + location.pathname).toBe("https://www.facebook.com/v25.0/dialog/oauth");
    expect(location.searchParams.get("client_id")).toBe("app-1");
    expect(location.searchParams.get("redirect_uri")).toBe(`${SITE}/api/meta/callback/facebook`);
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
    expect(state).toEqual({ nonce, agencyId: AGENCY, clientId: CLIENT, locale: "ar", from: "profile" });
  });

  it.each([["setup", "setup"], ["calendar", "calendar"], ["elsewhere", "profile"]])("remembers where the person came from: %s", async (from, kept) => {
    const location = new URL((await connectRequest(`&from=${from}`)).headers.get("location")!);
    const state = JSON.parse(Buffer.from(location.searchParams.get("state")!, "base64url").toString("utf8"));
    expect(state.from).toBe(kept);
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

  it("lets only a test agency's client through while Meta's approval is pending", async () => {
    vi.stubEnv("META_TEST_AGENCIES", AGENCY);
    expect((await connectRequest()).headers.get("location")).toContain("https://www.facebook.com/");
    // The address still names the test agency; the client belongs to another one, or cannot be seen.
    for (const real of ["99999999-9999-4999-8999-999999999999", null]) {
      clientAgency = real;
      const res = await connectRequest();
      expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });

  it("refuses when the Meta app is not configured", async () => {
    vi.stubEnv("META_APP_SECRET", "");
    const res = await connectRequest();
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
  });
});

describe("GET /api/meta/callback/facebook", () => {
  it("gives `state` for a cookie that does not match, and calls neither Meta nor the database", async () => {
    const res = await callbackRequest({ nonce: "nonce-a", cookie: "nonce-b" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=state#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expectCookieCleared(res);
  });

  it("gives `state` when the cookie is missing", async () => {
    const res = await callbackRequest({ nonce: "nonce-a" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=state#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("goes back to the calendar's start window when the sign-in began there", async () => {
    const res = await callbackRequest({ nonce: "n1", cookie: "n1", query: "error=access_denied", from: "calendar" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?start=calendar&account_error=denied`);
  });

  it("gives `denied` when the person cancelled at Meta", async () => {
    const res = await callbackRequest({ nonce: "n1", cookie: "n1", query: "error=access_denied" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=denied#client-accounts`);
    expect(fetchMock).not.toHaveBeenCalled();
    expectCookieCleared(res);
  });

  it("gives `exchange_failed` when Meta refuses the code", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 100 } }, 400));
    const res = await callbackRequest({ nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=exchange_failed#client-accounts`);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("exchanges and stores nothing for a client outside the test agencies", async () => {
    vi.stubEnv("META_TEST_AGENCIES", AGENCY);
    clientAgency = "99999999-9999-4999-8999-999999999999";
    const res = await callbackRequest({ nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  const facebook = (pages: object[]) =>
    meta({
      "/oauth/access_token": { access_token: "fb-token" },
      "/me/accounts": { data: pages },
      "/me": { id: "fbuser" },
    });

  it("stages a choice when the person manages two Pages, and sends them to choose", async () => {
    facebook([
      { id: "101", name: "Nile Dental", access_token: "page-1", instagram_business_account: { id: "1789", username: "niledental", name: "Nile" } },
      { id: "102", name: "Nile Dental Kids", access_token: "page-2" },
    ]);
    rpc.mockResolvedValue({ data: "33333333-3333-4333-8333-333333333333", error: null });
    const res = await callbackRequest({ nonce: "n1", cookie: "n1" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("stage_page_choice", {
      _client: CLIENT,
      _meta_user_id: "fbuser",
      _pages: [
        { id: "101", name: "Nile Dental", token: "page-1", instagram: { id: "1789", username: "niledental", name: "Nile" } },
        { id: "102", name: "Nile Dental Kids", token: "page-2", instagram: null },
      ],
    });
    expect(res.headers.get("location")).toBe(
      `${CLIENT_PAGE}/accounts/choose?choice=33333333-3333-4333-8333-333333333333`,
    );
    expect(res.headers.get("location")).not.toContain("page-");
    expectCookieCleared(res);
  });

  it("connects the one Page directly, with its Instagram account", async () => {
    facebook([{ id: "101", name: "Nile Dental", access_token: "page-1", instagram_business_account: { id: "1789", username: "niledental" } }]);
    rpc.mockResolvedValue({ data: "acc-1", error: null });
    const res = await callbackRequest({ nonce: "n1", cookie: "n1" });
    expect(rpc).toHaveBeenCalledWith("connect_client_page", {
      _client: CLIENT,
      _meta_user_id: "fbuser",
      _page: { id: "101", name: "Nile Dental", token: "page-1", instagram: { id: "1789", username: "niledental", name: null } },
    });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile#client-accounts`);
    expectCookieCleared(res);
  });

  it("maps a refusal from the database to `not_allowed`", async () => {
    facebook([{ id: "101", name: "Nile Dental", access_token: "page-1" }]);
    rpc.mockResolvedValue({ data: null, error: { message: "GP:not_allowed" } });
    const res = await callbackRequest({ nonce: "n1", cookie: "n1" });
    expect(res.headers.get("location")).toBe(`${CLIENT_PAGE}?tab=profile&account_error=not_allowed#client-accounts`);
  });

  it("gives `no_page` when the person manages no Page", async () => {
    facebook([]);
    const res = await callbackRequest({ nonce: "n1", cookie: "n1" });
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
