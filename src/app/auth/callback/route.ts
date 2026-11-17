import { type NextRequest, NextResponse } from "next/server";
import { postAuthTarget, signInErrorPath } from "@/lib/auth/redirects";
import { publicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// PKCE code exchange for OAuth sign-in (and for email confirmation when the
// default Supabase template is in use, which only works in the same browser).
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const target = postAuthTarget(searchParams.get("next"), [
    origin,
    publicEnv().siteUrl,
  ]);
  // Supabase reports OAuth failures as ?error=...; never echo its text.
  if (code && !searchParams.get("error")) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(target.path, origin));
  }
  return NextResponse.redirect(
    new URL(signInErrorPath(target.locale, "auth_failed", target.next), origin),
  );
}
