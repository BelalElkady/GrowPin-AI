import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { accountsHref } from "@/lib/projects/setup";
import { publicEnv } from "@/lib/env";
import { mayConnectMeta } from "@/lib/meta/access";
import { readMetaEnv } from "@/lib/meta/env";
import { authorizeUrl, encodeState } from "@/lib/meta/oauth";
import { accountOrigin } from "@/lib/meta/origin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Starts Meta's sign-in for one client: a plain navigation, so no security header changes.
// GET /api/meta/connect?agency=&client=&locale=&from=
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const locale = resolveLocale(q.get("locale"));
  const agencyId = q.get("agency") ?? "";
  const clientId = q.get("client") ?? "";
  const from = accountOrigin(q.get("from"));
  const site = publicEnv().siteUrl;
  if (!isUuid(agencyId) || !isUuid(clientId))
    return NextResponse.redirect(`${site}/${locale}/app`);
  const clientPath = `/${locale}/app/${agencyId}/projects/${clientId}`;

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(`${site}/${locale}/sign-in?next=${encodeURIComponent(clientPath)}`);

  const env = readMetaEnv(process.env);
  const { data: canEdit } = env ? await supabase.rpc("can_edit_client", { _client: clientId }) : { data: false };
  if (!env || canEdit !== true || !(await mayConnectMeta(supabase, env, clientId)))
    return NextResponse.redirect(
      `${site}/${locale}${accountsHref(agencyId, clientId, from, "not_allowed")}`,
    );

  const nonce = crypto.randomUUID();
  const state = encodeState({ nonce, agencyId, clientId, locale, from });
  const res = NextResponse.redirect(authorizeUrl(env, `${site}/api/meta/callback/facebook`, state));
  res.cookies.set("gp_meta_state", nonce, {
    httpOnly: true,
    sameSite: "lax",
    path: "/api/meta",
    maxAge: 600,
    secure: !isLocalhost(site),
  });
  return res;
}

function isLocalhost(site: string): boolean {
  const u = new URL(site);
  return u.protocol === "http:" && u.hostname === "localhost";
}
