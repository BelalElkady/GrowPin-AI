import { type NextRequest, NextResponse } from "next/server";
import { clientTabHref } from "@/lib/clients/tabs";
import { toErrorCode } from "@/lib/errors";
import { publicEnv } from "@/lib/env";
import { readMetaEnv, type MetaEnv } from "@/lib/meta/env";
import {
  exchangeFacebookCode,
  exchangeInstagramCode,
  instagramProfile,
  MetaError,
  readState,
  type Fetch,
  type StateData,
} from "@/lib/meta/oauth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type ConnectError = "denied" | "state" | "not_allowed" | "personal_account" | "no_page" | "exchange_failed";
type Outcome = { error: ConnectError } | { choice: string } | { ok: true };

const COOKIE = "gp_meta_state";
// connect_client_account and stage_page_choice cap names at 200 characters and a choice at 50 Pages.
const MAX_NAME = 200;
const MAX_PAGES = 50;
const PROFESSIONAL = new Set(["BUSINESS", "MEDIA_CREATOR"]);

// Meta sends the person back here after sign-in. Nothing is exchanged or stored unless the state
// matches the nonce in the cookie set by /api/meta/connect; the cookie is cleared on every outcome.
// Tokens never leave the server: they go to the database RPCs and nowhere else (no logs, no URLs).
export async function GET(request: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const q = request.nextUrl.searchParams;
  const site = publicEnv().siteUrl;
  const raw = q.get("state");
  const state = readState(raw, request.cookies.get(COOKIE)?.value);

  let target: string;
  if (!state || state.platform !== platform) {
    // The state did not match: it still names where the person came from, which is only used to
    // send them back to their client page (an id-checked path on this site) with the error.
    const back = readState(raw, nonceOf(raw));
    target = back ? withOutcome(site, back, { error: "state" }) : `${site}/en/app`;
  } else if (q.get("error") || !q.get("code")) {
    target = withOutcome(site, state, { error: "denied" });
  } else {
    target = withOutcome(site, state, await connect(state, q.get("code")!, `${site}/api/meta/callback/${state.platform}`));
  }

  const res = NextResponse.redirect(target);
  res.cookies.set(COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/api/meta",
    maxAge: 0,
    secure: !isLocalhost(site),
  });
  return res;
}

async function connect(state: StateData, code: string, redirectUri: string): Promise<Outcome> {
  const env = readMetaEnv(process.env);
  if (!env) return { error: "not_allowed" };
  // Read at call time, so the global fetch stays replaceable.
  const f: Fetch = (url, init) => fetch(url, init);
  try {
    return state.platform === "instagram"
      ? await connectInstagram(env, state, code, redirectUri, f)
      : await connectFacebook(env, state, code, redirectUri, f);
  } catch (e) {
    // A MetaError or anything unexpected: the error is not logged, as it may hold Meta's answer.
    if (!(e instanceof MetaError)) console.error("meta callback failed", e instanceof Error ? e.name : "unknown");
    return { error: "exchange_failed" };
  }
}

async function connectInstagram(env: MetaEnv, state: StateData, code: string, redirectUri: string, f: Fetch): Promise<Outcome> {
  const { token, expiresAt, userId } = await exchangeInstagramCode(env, code, redirectUri, f);
  const profile = await instagramProfile(env, token, f);
  if (!PROFESSIONAL.has(profile.accountType)) return { error: "personal_account" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("connect_client_account", {
    _client: state.clientId,
    _platform: "instagram",
    _external_id: profile.userId,
    _handle: profile.username,
    // null when the profile has no name (the RPC takes null; the generated types omit it).
    _display_name: (profile.name?.slice(0, MAX_NAME) ?? null) as string,
    _meta_user_id: userId,
    _token: token,
    _expires_at: expiresAt,
  });
  return error ? rpcError(error) : { ok: true };
}

async function connectFacebook(env: MetaEnv, state: StateData, code: string, redirectUri: string, f: Fetch): Promise<Outcome> {
  const { metaUserId, pages } = await exchangeFacebookCode(env, code, redirectUri, f);
  if (pages.length === 0) return { error: "no_page" };
  const supabase = await createSupabaseServerClient();
  if (pages.length === 1) {
    const [page] = pages;
    const name = page.name.slice(0, MAX_NAME);
    const { error } = await supabase.rpc("connect_client_account", {
      _client: state.clientId,
      _platform: "facebook",
      _external_id: page.id,
      _handle: name,
      _display_name: name,
      _meta_user_id: metaUserId,
      _token: page.token,
      // A Page token from a long-lived user token does not expire; the RPC takes null for that.
      _expires_at: null as unknown as string,
    });
    return error ? rpcError(error) : { ok: true };
  }
  const { data, error } = await supabase.rpc("stage_page_choice", {
    _client: state.clientId,
    _meta_user_id: metaUserId,
    _pages: pages.slice(0, MAX_PAGES).map((p) => ({ id: p.id, name: p.name.slice(0, MAX_NAME), token: p.token })),
  });
  return error || !data ? rpcError(error) : { choice: data };
}

function rpcError(error: unknown): Outcome {
  const code = toErrorCode(error);
  return { error: code === "not_allowed" || code === "not_authenticated" ? "not_allowed" : "exchange_failed" };
}

function withOutcome(site: string, s: StateData, outcome: Outcome): string {
  const clientPage = `${site}/${s.locale}/app/${s.agencyId}/clients/${s.clientId}`;
  if ("choice" in outcome) return `${clientPage}/accounts/choose?choice=${encodeURIComponent(outcome.choice)}`;
  const accounts = `${site}/${s.locale}${clientTabHref(s.agencyId, s.clientId, "profile")}`;
  if ("error" in outcome) return `${accounts}&account_error=${outcome.error}#client-accounts`;
  return `${accounts}#client-accounts`;
}

// The nonce the state itself carries; only used to read a mismatched state's return address.
function nonceOf(raw: string | null): string | undefined {
  try {
    const nonce = (JSON.parse(Buffer.from(raw ?? "", "base64url").toString("utf8")) as { nonce?: unknown }).nonce;
    return typeof nonce === "string" ? nonce : undefined;
  } catch {
    return undefined;
  }
}

function isLocalhost(site: string): boolean {
  const u = new URL(site);
  return u.protocol === "http:" && u.hostname === "localhost";
}
