import { type NextRequest, NextResponse } from "next/server";
import { accountsHref } from "@/lib/projects/setup";
import { toErrorCode } from "@/lib/errors";
import { publicEnv } from "@/lib/env";
import { mayConnectMeta } from "@/lib/meta/access";
import { readMetaEnv } from "@/lib/meta/env";
import { exchangeFacebookCode, MetaError, type MetaPage, readState, type Fetch, type StateData } from "@/lib/meta/oauth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type ConnectError = "denied" | "state" | "not_allowed" | "no_page" | "exchange_failed";
type Outcome = { error: ConnectError } | { choice: string } | { ok: true };

const COOKIE = "gp_meta_state";
// connect_client_page and stage_page_choice cap names at 200 characters and a choice at 50 Pages.
const MAX_NAME = 200;
const MAX_PAGES = 50;

// Meta sends the person back here after sign-in. Nothing is exchanged or stored unless the state
// matches the nonce in the cookie set by /api/meta/connect; the cookie is cleared on every outcome.
// Tokens never leave the server: they go to the database RPCs and nowhere else (no logs, no URLs).
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const site = publicEnv().siteUrl;
  const raw = q.get("state");
  const state = readState(raw, request.cookies.get(COOKIE)?.value);

  let target: string;
  if (!state) {
    // The state did not match: it still names where the person came from, which is only used to
    // send them back to their client page (an id-checked path on this site) with the error.
    const back = readState(raw, nonceOf(raw));
    target = back ? withOutcome(site, back, { error: "state" }) : `${site}/en/app`;
  } else if (q.get("error") || !q.get("code")) {
    target = withOutcome(site, state, { error: "denied" });
  } else {
    target = withOutcome(site, state, await connect(state, q.get("code")!, `${site}/api/meta/callback/facebook`));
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
    if (!(await mayConnectMeta(await createSupabaseServerClient(), env, state.clientId))) return { error: "not_allowed" };
    return await connectPages(state, await exchangeFacebookCode(env, code, redirectUri, f));
  } catch (e) {
    // A MetaError or anything unexpected: the error is not logged, as it may hold Meta's answer.
    if (!(e instanceof MetaError)) console.error("meta callback failed", e instanceof Error ? e.name : "unknown");
    return { error: "exchange_failed" };
  }
}

// One Page is connected at once, with the Instagram account linked to it; with several, the person picks.
async function connectPages(state: StateData, { metaUserId, pages }: { metaUserId: string; pages: MetaPage[] }): Promise<Outcome> {
  if (pages.length === 0) return { error: "no_page" };
  const supabase = await createSupabaseServerClient();
  const named = pages.slice(0, MAX_PAGES).map((p) => ({
    ...p,
    name: p.name.slice(0, MAX_NAME),
    instagram: p.instagram && { ...p.instagram, name: p.instagram.name?.slice(0, MAX_NAME) ?? null },
  }));
  if (named.length === 1) {
    const { error } = await supabase.rpc("connect_client_page", { _client: state.clientId, _meta_user_id: metaUserId, _page: named[0] });
    return error ? rpcError(error) : { ok: true };
  }
  const { data, error } = await supabase.rpc("stage_page_choice", { _client: state.clientId, _meta_user_id: metaUserId, _pages: named });
  return error || !data ? rpcError(error) : { choice: data };
}

function rpcError(error: unknown): Outcome {
  const code = toErrorCode(error);
  return { error: code === "not_allowed" || code === "not_authenticated" ? "not_allowed" : "exchange_failed" };
}

function withOutcome(site: string, s: StateData, outcome: Outcome): string {
  const clientPage = `${site}/${s.locale}/app/${s.agencyId}/projects/${s.clientId}`;
  if ("choice" in outcome) return `${clientPage}/accounts/choose?choice=${encodeURIComponent(outcome.choice)}${s.from === "setup" ? "&from=setup" : ""}`;
  return `${site}/${s.locale}${accountsHref(s.agencyId, s.clientId, s.from, "error" in outcome ? outcome.error : undefined)}`;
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
