"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { routing } from "@/i18n/routing";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { publicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildConfirmRedirect, resetPasswordPath } from "./redirects";
import { resolveLocale } from "./resolve-locale";
import { safeNextPath } from "./safe-next";

async function landingPath(next: string | undefined): Promise<string> {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  let locale: string = routing.defaultLocale;
  if (auth.user) {
    const { data } = await supabase
      .from("user_preferences")
      .select("locale")
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (data?.locale) locale = resolveLocale(data.locale);
  }
  return safeNextPath(next, `/${locale}/app`);
}

export async function signUp(
  rawLocale: Locale,
  formData: { fullName: string; email: string; password: string; next?: string },
): Promise<ActionResult<{ confirmEmail: string }>> {
  const locale = resolveLocale(rawLocale);
  const fullName = formData.fullName.trim();
  const email = formData.email.trim();
  if (!fullName || !email || formData.password.length < 8)
    return { ok: false, error: formData.password.length < 8 ? "weak_password" : "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: formData.password,
    options: {
      data: { full_name: fullName.slice(0, 120), locale },
      // Carries the sanitized `next` (or /<locale>/app) through the
      // confirmation email so the invite and language survive.
      emailRedirectTo: buildConfirmRedirect(
        publicEnv().siteUrl,
        locale,
        formData.next,
      ),
    },
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  // Obfuscated duplicate (confirmations on): no identities returned.
  if (data.user && data.user.identities?.length === 0)
    return { ok: false, error: "email_taken" };
  // Email confirmation required: no session yet. Not an error: the form
  // tells the user to check their inbox.
  if (!data.session) return { ok: true, data: { confirmEmail: email } };
  // Record the UI language the user signed up in.
  await supabase
    .from("user_preferences")
    .update({ locale })
    .eq("user_id", data.user!.id);
  redirect(await landingPath(formData.next));
}

export async function signIn(
  _locale: Locale,
  formData: { email: string; password: string; next?: string },
): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: formData.email.trim(),
    password: formData.password,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  redirect(await landingPath(formData.next));
}

// Emails a link to choose a new password. The answer is the same whether or not the address has an account.
export async function requestPasswordReset(
  rawLocale: Locale,
  formData: { email: string; next?: string },
): Promise<ActionResult<{ email: string }>> {
  const locale = resolveLocale(rawLocale);
  const email = formData.email.trim();
  if (!email) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: buildConfirmRedirect(publicEnv().siteUrl, locale, resetPasswordPath(locale, formData.next)),
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  return { ok: true, data: { email } };
}

// Saves the new password of the person the reset link signed in.
export async function resetPassword(formData: { password: string; next?: string }): Promise<ActionResult> {
  if (formData.password.length < 8) return { ok: false, error: "weak_password" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.auth.updateUser({ password: formData.password });
  if (error) return { ok: false, error: toErrorCode(error) };
  // Whoever knew the old password is signed out.
  await supabase.auth.signOut({ scope: "others" });
  redirect(await landingPath(formData.next));
}

export async function signOut(
  rawLocale: Locale,
  next?: string,
): Promise<void> {
  const locale = resolveLocale(rawLocale);
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  const target = next ? safeNextPath(next, "") : "";
  redirect(
    target
      ? `/${locale}/sign-in?next=${encodeURIComponent(target)}`
      : `/${locale}/sign-in`,
  );
}

export async function signInWithGoogle(
  rawLocale: Locale,
  next?: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const supabase = await createSupabaseServerClient();
  const h = await headers();
  const origin = h.get("origin") ?? publicEnv().siteUrl;
  const target = safeNextPath(next, `/${locale}/app`);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(target)}`,
    },
  });
  if (error || !data.url) return { ok: false, error: toErrorCode(error) };
  redirect(data.url);
}
