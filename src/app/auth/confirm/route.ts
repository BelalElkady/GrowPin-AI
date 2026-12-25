import type { EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { authFailurePath, isResetPasswordPath, postAuthTarget, resetPasswordPath } from "@/lib/auth/redirects";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { publicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Email confirmation and password reset via token_hash (Supabase's SSR pattern). Unlike the PKCE
// code exchange, this works when the link is opened on another device or
// browser, because no code verifier cookie is needed.
const OTP_TYPES: readonly EmailOtpType[] = ["email", "signup", "recovery"];

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  // The public address: behind the proxy, request.url holds the server's own (0.0.0.0:3000).
  const { siteUrl } = publicEnv();
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const target = postAuthTarget(searchParams.get("next"), [siteUrl]);

  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      // Without a usable `next`, land in the language chosen at sign-up.
      const locale = target.next
        ? target.locale
        : resolveLocale(data.user?.user_metadata?.locale);
      const path =
        type === "recovery" && !isResetPasswordPath(target.next)
          ? resetPasswordPath(locale, target.next)
          : (target.next ?? `/${locale}/app`);
      return NextResponse.redirect(new URL(path, siteUrl));
    }
  }
  return NextResponse.redirect(
    new URL(authFailurePath(target, "confirm_failed", type === "recovery"), siteUrl),
  );
}
