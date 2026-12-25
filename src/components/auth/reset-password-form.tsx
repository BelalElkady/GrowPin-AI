"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resetPassword } from "@/lib/auth/actions";
import type { ErrorCode } from "@/lib/errors";

export function ResetPasswordForm({ next }: { next?: string }) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    setError(null);
    startTransition(async () => {
      // On success the action redirects and never returns.
      const res = await resetPassword({ password, next });
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">{t("reset.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("reset.body")}</p>
      </div>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">{t("reset.password")}</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            aria-describedby="password-hint"
            minLength={8}
            required
          />
          <p id="password-hint" className="text-xs text-muted-foreground">
            {t("passwordHint")}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive" data-testid="auth-error">
            {te(error)}
          </p>
        )}
        <Button type="submit" disabled={pending} data-testid="reset-submit">
          {t("reset.submit")}
        </Button>
      </form>
    </div>
  );
}
