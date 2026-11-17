"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { signOut } from "@/lib/auth/actions";
import type { ErrorCode } from "@/lib/errors";
import { acceptInvitationAction } from "@/lib/team/actions";

export function AcceptInvite({
  token,
  email,
}: {
  token: string;
  email: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function accept() {
    setError(null);
    startTransition(async () => {
      const res = await acceptInvitationAction(locale, token);
      // On success the action redirects and never returns.
      if (res && !res.ok) setError(res.error);
    });
  }

  function switchAccount() {
    startTransition(async () => {
      await signOut(locale, `/${locale}/invite/${token}`);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" data-testid="invite-signed-in-as">
        {t.rich("invite.signedInAs", {
          email,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        })}
      </p>
      {error && (
        <p
          role="alert"
          data-testid="invite-accept-error"
          className="text-sm text-destructive"
        >
          {t(`errors.${error}`)}
        </p>
      )}
      <Button
        type="button"
        disabled={pending}
        onClick={accept}
        data-testid="invite-accept"
      >
        {t("invite.accept")}
      </Button>
      {error === "invitation_email_mismatch" && (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={switchAccount}
          data-testid="invite-switch-account"
        >
          {t("invite.switchAccount")}
        </Button>
      )}
    </div>
  );
}
