import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { authFailurePath, resetPasswordPath } from "@/lib/auth/redirects";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { safeNextPath } from "@/lib/auth/safe-next";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Opened by the link in the reset email, which has already signed the person in.
export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  setRequestLocale(locale);
  const next = safeNextPath((await searchParams).next, "") || undefined;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(authFailurePath({ next: resetPasswordPath(locale, next), locale }, "auth_failed"));
  return <ResetPasswordForm next={next} />;
}
