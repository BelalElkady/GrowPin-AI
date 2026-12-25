"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { signIn, signInWithGoogle, signUp } from "@/lib/auth/actions";
import type { AuthErrorCode } from "@/lib/auth/redirects";
import type { ErrorCode } from "@/lib/errors";

export function AuthForm({
  mode,
  next,
  googleEnabled,
  notice,
}: {
  mode: "sign-in" | "sign-up";
  next?: string;
  googleEnabled: boolean;
  // Whitelisted error from /auth/callback or /auth/confirm.
  notice?: AuthErrorCode | null;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [error, setError] = useState<ErrorCode | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const isSignUp = mode === "sign-up";
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : "";

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "");
    const password = String(f.get("password") ?? "");
    setError(null);
    startTransition(async () => {
      // On success the actions redirect and never return, except sign-up
      // when the email must be confirmed first.
      if (isSignUp) {
        const res = await signUp(locale, {
          fullName: String(f.get("fullName") ?? ""),
          email,
          password,
          next,
        });
        if (!res) return;
        if (res.ok) setConfirmEmail(res.data.confirmEmail);
        else setError(res.error);
      } else {
        const res = await signIn(locale, { email, password, next });
        if (res && !res.ok) setError(res.error);
      }
    });
  }

  if (confirmEmail)
    return (
      <AuthCard title={t("auth.checkEmailTitle")}>
        <div className="flex flex-col gap-3 text-center" role="status" data-testid="check-email">
          <p className="text-sm">
            {t.rich("auth.checkEmailBody", {
              email: confirmEmail,
              bdi: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
            })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("auth.checkEmailHint")}
          </p>
        </div>
      </AuthCard>
    );

  return (
    <AuthCard
      title={t(isSignUp ? "auth.signUpTitle" : "auth.signInTitle")}
      subtitle={t(isSignUp ? "auth.signUpSubtitle" : "auth.signInSubtitle")}
      footer={
        <>
          {t(isSignUp ? "auth.haveAccount" : "auth.noAccount")}{" "}
          <Link
            href={`${isSignUp ? "/sign-in" : "/sign-up"}${nextQuery}`}
            className="font-semibold text-foreground underline underline-offset-4"
          >
            {t(isSignUp ? "auth.signIn" : "auth.signUp")}
          </Link>
        </>
      }
    >
      {notice && !error && (
        <p
          role="alert"
          data-testid="auth-notice"
          className="text-sm text-destructive"
        >
          {t(`auth.callbackErrors.${notice}`)}
        </p>
      )}
      {googleEnabled && (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await signInWithGoogle(locale, next);
                if (res && !res.ok) setError(res.error);
              })
            }
          >
            <GoogleIcon />
            {t("auth.continueWithGoogle")}
          </Button>
          <p className="flex items-center gap-4 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
            {t("auth.or")}
          </p>
        </>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        {isSignUp && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="fullName">{t("auth.fullName")}</Label>
            <Input
              id="fullName"
              name="fullName"
              autoComplete="name"
              required
              maxLength={120}
            />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">{t("auth.email")}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">{t("auth.password")}</Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            minLength={isSignUp ? 8 : undefined}
            required
          />
          {isSignUp && (
            <p className="text-xs text-muted-foreground">
              {t("auth.passwordHint")}
            </p>
          )}
          {!isSignUp && (
            <Link
              href={`/forgot-password${nextQuery}`}
              className="self-start py-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
              data-testid="forgot-password"
            >
              {t("auth.forgot.link")}
            </Link>
          )}
        </div>
        {error && (
          <p
            role="alert"
            data-testid="auth-error"
            className="text-sm text-destructive"
          >
            {t(`errors.${error}`)}
          </p>
        )}
        <Button type="submit" disabled={pending} data-testid="auth-submit">
          {t(isSignUp ? "auth.submitSignUp" : "auth.submitSignIn")}
        </Button>
      </form>
    </AuthCard>
  );
}

// Google's own colours, as its sign-in button rules ask.
function GoogleIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a12 12 0 0 0 0 10.76l3.98-3.09Z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z" />
    </svg>
  );
}
