import { type NextRequest, NextResponse } from "next/server";
import { authFailurePath, postAuthTarget } from "@/lib/auth/redirects";
import { publicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// PKCE code exchange for OAuth sign-in (and for email confirmation when the
// default Supabase template is in use, which only works in the same browser).
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  // The public address: behind the proxy, request.url holds the server's own (0.0.0.0:3000).
  const { siteUrl } = publicEnv();
  const code = searchParams.get("code");
  const target = postAuthTarget(searchParams.get("next"), [siteUrl]);
  // Supabase reports OAuth failures as ?error=...; never echo its text.
  if (code && !searchParams.get("error")) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(target.path, siteUrl));
  }
  return NextResponse.redirect(
    new URL(authFailurePath(target, "auth_failed"), siteUrl),
  );
}
