import { setRequestLocale } from "next-intl/server";
import { AuthForm } from "@/components/auth/auth-form";
import { parseAuthError } from "@/lib/auth/redirects";
import { safeNextPath } from "@/lib/auth/safe-next";

export default async function SignInPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { next, error } = await searchParams;
  return (
    <AuthForm
      mode="sign-in"
      next={next ? safeNextPath(next, "") || undefined : undefined}
      googleEnabled={process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true"}
      notice={parseAuthError(error)}
    />
  );
}
