import { z } from "zod";
import { META_GRAPH_VERSION, META_SCOPES } from "./endpoints";
import { metaUrl, type MetaEnv } from "./env";
import { ACCOUNT_ORIGINS, type AccountOrigin } from "./origin";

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
  locale: "en" | "ar";
  /** Where the person started, and goes back to. Absent means the project's profile. */
  from?: AccountOrigin;
};

const stateSchema = z.object({
  nonce: z.string().min(1),
  agencyId: z.uuid(),
  clientId: z.uuid(),
  locale: z.enum(["en", "ar"]),
  from: z.enum(ACCOUNT_ORIGINS).optional(),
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

// One Facebook sign-in gives the person's Pages and the Instagram account linked to each.
export function authorizeUrl(env: MetaEnv, redirectUri: string, state: string): string {
  const url = new URL(metaUrl(env, "www.facebook.com", `/${META_GRAPH_VERSION}/dialog/oauth`));
  url.searchParams.set("client_id", env.appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  if (env.loginConfigId) url.searchParams.set("config_id", env.loginConfigId);
  else url.searchParams.set("scope", META_SCOPES);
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


export type MetaPage = { id: string; name: string; token: string; instagram: { id: string; username: string; name: string | null } | null };

const PAGE_FIELDS = "id,name,access_token,instagram_business_account{id,username,name}";
// Meta gives this only for a business or creator account linked to the Page. An answer in another shape
// counts as none, so the Page still connects.
const instagramSchema = z
  .object({ id: idSchema, username: z.string().min(1), name: z.string().nullish() })
  .nullish()
  .catch(null);

export async function exchangeFacebookCode(
  env: MetaEnv,
  code: string,
  redirectUri: string,
  f: Fetch,
): Promise<{ metaUserId: string; pages: MetaPage[] }> {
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
    data: z.array(
      z.object({ id: idSchema, name: z.string(), access_token: z.string().min(1), instagram_business_account: instagramSchema }),
    ),
    paging: z.object({ next: z.string().nullish() }).nullish(),
  });
  // `paging.next` is untrusted: follow it only on the Graph host of this env, and for at most MAX_PAGE_REQUESTS pages.
  const graphOrigin = new URL(metaUrl(env, "graph.facebook.com", "/")).origin;
  const pages: MetaPage[] = [];
  let accounts = parse(
    accountsSchema,
    await graph("/me/accounts", { fields: PAGE_FIELDS, limit: "100", access_token: long.access_token }),
  );
  for (let requests = 1; ; requests++) {
    for (const p of accounts.data) {
      const ig = p.instagram_business_account;
      pages.push({ id: p.id, name: p.name, token: p.access_token, instagram: ig ? { id: ig.id, username: ig.username, name: ig.name ?? null } : null });
    }
    const next = accounts.paging?.next;
    if (!next || requests >= MAX_PAGE_REQUESTS || !isOnOrigin(next, graphOrigin)) break;
    accounts = parse(accountsSchema, await call(f, next));
  }
  return { metaUserId: me.id, pages };
}
