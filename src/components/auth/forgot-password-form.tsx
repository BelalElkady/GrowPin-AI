"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { requestPasswordReset } from "@/lib/auth/actions";
import type { ErrorCode } from "@/lib/errors";

export function ForgotPasswordForm({ next, linkExpired }: { next?: string; linkExpired: boolean }) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [error, setError] = useState<ErrorCode | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    setError(null);
    startTransition(async () => {
      const res = await requestPasswordReset(locale, { email, next });
      if (res.ok) setSentTo(res.data.email);
      else setError(res.error);
    });
  }

  const back = (
    <Link
      href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      className="self-start text-sm font-medium underline underline-offset-4"
    >
      {t("forgot.back")}
    </Link>
  );

  if (sentTo)
    return (
      <div className="flex flex-col gap-3" role="status" data-testid="reset-sent">
        <h1 className="text-2xl font-bold">{t("forgot.sentTitle")}</h1>
        <p className="text-sm">
          {t.rich("forgot.sentBody", {
            email: sentTo,
            bdi: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
          })}
        </p>
        <p className="text-sm text-muted-foreground">{t("checkEmailHint")}</p>
        {back}
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">{t("forgot.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("forgot.body")}</p>
      </div>
      {linkExpired && !error && (
        <p role="alert" className="text-sm text-destructive" data-testid="reset-link-expired">
          {t("forgot.linkExpired")}
        </p>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">{t("email")}</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive" data-testid="auth-error">
            {te(error)}
          </p>
        )}
        <Button type="submit" disabled={pending} data-testid="reset-request-submit">
          {t("forgot.submit")}
        </Button>
      </form>
      {back}
    </div>
  );
}
