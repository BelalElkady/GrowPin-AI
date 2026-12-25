"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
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
      <div
        className="flex flex-col gap-3"
        role="status"
        data-testid="check-email"
      >
        <h1 className="text-2xl font-bold">{t("auth.checkEmailTitle")}</h1>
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
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">
          {t(isSignUp ? "auth.signUpTitle" : "auth.signInTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(isSignUp ? "auth.signUpSubtitle" : "auth.signInSubtitle")}
        </p>
      </div>
      {notice && !error && (
        <p
          role="alert"
          data-testid="auth-notice"
          className="text-sm text-destructive"
        >
          {t(`auth.callbackErrors.${notice}`)}
        </p>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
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
          <Input
            id="password"
            name="password"
            type="password"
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
      {googleEnabled && (
        <>
          <p className="text-center text-xs text-muted-foreground">
            {t("auth.or")}
          </p>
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
            {t("auth.continueWithGoogle")}
          </Button>
        </>
      )}
      <p className="text-center text-sm text-muted-foreground">
        {t(isSignUp ? "auth.haveAccount" : "auth.noAccount")}{" "}
        <Link
          href={`${isSignUp ? "/sign-in" : "/sign-up"}${nextQuery}`}
          className="font-medium text-foreground underline"
        >
          {t(isSignUp ? "auth.signIn" : "auth.signUp")}
        </Link>
      </p>
    </div>
  );
}
