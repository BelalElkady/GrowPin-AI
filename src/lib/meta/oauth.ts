import { z } from "zod";
import { FACEBOOK_SCOPES, INSTAGRAM_SCOPES, META_GRAPH_VERSION } from "./endpoints";
import { metaUrl, type MetaEnv } from "./env";

export type MetaPlatform = "instagram" | "facebook";
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

// --- Errors ---

export class MetaError extends Error {
  constructor(
    public kind: "token" | "rate_limit" | "unavailable" | "not_found",
    message: string,
  ) {
    super(message);
    this.name = "MetaError";
  }
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);

// Maps an HTTP status and a Graph error body to the failure kinds callers act on.
export function metaError(status: number, body: unknown): MetaError {
  const error = (body as { error?: { code?: unknown } } | null | undefined)?.error;
  const code = typeof error?.code === "number" ? error.code : null;
  if (code === 190) return new MetaError("token", "Meta rejected the access token");
  if (code !== null && RATE_LIMIT_CODES.has(code)) return new MetaError("rate_limit", `Meta rate limit (code ${code})`);
  if (status === 404) return new MetaError("not_found", "Meta object not found");
  return new MetaError("unavailable", `Meta request failed (HTTP ${status})`);
}

// --- State ---

export type StateData = {
  nonce: string;
  agencyId: string;
  clientId: string;
  platform: MetaPlatform;
  locale: "en" | "ar";
  /** Where the person started, and goes back to. Absent means the project's profile. */
  from?: "setup" | "profile";
};

const stateSchema = z.object({
  nonce: z.string().min(1),
  agencyId: z.uuid(),
  clientId: z.uuid(),
  platform: z.enum(["instagram", "facebook"]),
  locale: z.enum(["en", "ar"]),
  from: z.enum(["setup", "profile"]).optional(),
});

export function encodeState(s: StateData): string {
  return Buffer.from(JSON.stringify(s)).toString("base64url");
}

// Null unless the value parses, every field is valid, and its nonce equals the one in the state cookie.
export function readState(raw: string | null, cookieNonce: string | undefined): StateData | null {
  if (!raw || !cookieNonce) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const parsed = stateSchema.safeParse(json);
  if (!parsed.success || parsed.data.nonce !== cookieNonce) return null;
  return parsed.data;
}

// --- Sign-in ---

export function authorizeUrl(env: MetaEnv, platform: MetaPlatform, redirectUri: string, state: string): string {
  const instagram = platform === "instagram";
  const url = new URL(
    instagram
      ? metaUrl(env, "www.instagram.com", "/oauth/authorize")
      : metaUrl(env, "www.facebook.com", `/${META_GRAPH_VERSION}/dialog/oauth`),
  );
  url.searchParams.set("client_id", instagram ? env.instagramAppId : env.appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", instagram ? INSTAGRAM_SCOPES : FACEBOOK_SCOPES);
  url.searchParams.set("state", state);
  return url.toString();
}

// Runs one request and returns the parsed JSON body; a non-2xx answer or a network failure becomes a MetaError.
async function call(f: Fetch, url: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await f(url, init);
  } catch {
    throw new MetaError("unavailable", "Could not reach Meta");
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw metaError(res.status, body);
  return body;
}

function withParams(url: string, params: Record<string, string>): string {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

const MAX_PAGE_REQUESTS = 5;

function isOnOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

const idSchema = z.union([z.string().min(1), z.number()]).transform(String);

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const out = schema.safeParse(body);
  if (!out.success) throw new MetaError("unavailable", "Unexpected answer from Meta");
  return out.data;
}


export async function exchangeInstagramCode(
  env: MetaEnv,
  code: string,
  redirectUri: string,
  f: Fetch,
): Promise<{ token: string; expiresAt: string; userId: string }> {
  const form = new URLSearchParams({
    client_id: env.instagramAppId,
    client_secret: env.instagramAppSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  });
  const short = parse(
    z.object({ access_token: z.string().min(1), user_id: idSchema }),
    await call(f, metaUrl(env, "api.instagram.com", "/oauth/access_token"), { method: "POST", body: form }),
  );
  // GET with client_secret in the query: Meta documents this exchange as GET only. MetaError never carries the URL.
  const long = parse(
    z.object({ access_token: z.string().min(1), expires_in: z.number() }),
    await call(
      f,
      withParams(metaUrl(env, "graph.instagram.com", "/access_token"), {
        grant_type: "ig_exchange_token",
        client_secret: env.instagramAppSecret,
        access_token: short.access_token,
      }),
    ),
  );
  return {
    token: long.access_token,
    expiresAt: new Date(Date.now() + long.expires_in * 1000).toISOString(),
    userId: short.user_id,
  };
}

// Instagram answers with a new token and its lifetime in seconds. The old token goes in the query, as Meta
// documents it; MetaError never carries the URL.
export async function refreshInstagramToken(
  env: MetaEnv,
  token: string,
  f: Fetch,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: string }> {
  const body = parse(
    z.object({ access_token: z.string().min(1), expires_in: z.number() }),
    await call(
      f,
      withParams(metaUrl(env, "graph.instagram.com", "/refresh_access_token"), {
        grant_type: "ig_refresh_token",
        access_token: token,
      }),
    ),
  );
  return { token: body.access_token, expiresAt: new Date(now.getTime() + body.expires_in * 1000).toISOString() };
}

export async function instagramProfile(
  env: MetaEnv,
  token: string,
  f: Fetch,
): Promise<{ userId: string; username: string; name: string | null; accountType: string }> {
  const body = parse(
    z.object({
      user_id: idSchema,
      username: z.string(),
      name: z.string().nullish(),
      account_type: z.string(),
    }),
    await call(
      f,
      withParams(metaUrl(env, "graph.instagram.com", `/${META_GRAPH_VERSION}/me`), {
        fields: "user_id,username,name,account_type",
        access_token: token,
      }),
    ),
  );
  return { userId: body.user_id, username: body.username, name: body.name ?? null, accountType: body.account_type };
}

export async function exchangeFacebookCode(
  env: MetaEnv,
  code: string,
  redirectUri: string,
  f: Fetch,
): Promise<{ userToken: string; metaUserId: string; pages: { id: string; name: string; token: string }[] }> {
  const tokenSchema = z.object({ access_token: z.string().min(1) });
  // The Facebook token exchanges are documented by Meta as GET with client_secret in the query; MetaError never carries the URL.
  const graph = (path: string, params: Record<string, string>) =>
    call(f, withParams(metaUrl(env, "graph.facebook.com", `/${META_GRAPH_VERSION}${path}`), params));

  const short = parse(
    tokenSchema,
    await graph("/oauth/access_token", {
      client_id: env.appId,
      client_secret: env.appSecret,
      redirect_uri: redirectUri,
      code,
    }),
  );
  const long = parse(
    tokenSchema,
    await graph("/oauth/access_token", {
      grant_type: "fb_exchange_token",
      client_id: env.appId,
      client_secret: env.appSecret,
      fb_exchange_token: short.access_token,
    }),
  );
  const me = parse(z.object({ id: idSchema }), await graph("/me", { fields: "id", access_token: long.access_token }));
  const accountsSchema = z.object({
    data: z.array(z.object({ id: idSchema, name: z.string(), access_token: z.string().min(1) })),
    paging: z.object({ next: z.string().nullish() }).nullish(),
  });
  // `paging.next` is untrusted: follow it only on the Graph host of this env, and for at most MAX_PAGE_REQUESTS pages.
  const graphOrigin = new URL(metaUrl(env, "graph.facebook.com", "/")).origin;
  const pages: { id: string; name: string; token: string }[] = [];
  let accounts = parse(
    accountsSchema,
    await graph("/me/accounts", { fields: "id,name,access_token", limit: "100", access_token: long.access_token }),
  );
  for (let requests = 1; ; requests++) {
    for (const p of accounts.data) pages.push({ id: p.id, name: p.name, token: p.access_token });
    const next = accounts.paging?.next;
    if (!next || requests >= MAX_PAGE_REQUESTS || !isOnOrigin(next, graphOrigin)) break;
    accounts = parse(accountsSchema, await call(f, next));
  }
  return {
    userToken: long.access_token,
    metaUserId: me.id,
    pages,
  };
}
