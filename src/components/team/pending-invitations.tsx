"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import type { AgencyRole } from "@/lib/agency/permissions";
import type { ErrorCode } from "@/lib/errors";
import { revokeInvitationAction } from "@/lib/team/actions";

export type PendingInvitation = {
  id: string;
  email: string;
  role: AgencyRole;
  token: string;
  expiresAt: string;
};

export function PendingInvitations({
  agencyId,
  invitations,
}: {
  agencyId: string;
  invitations: PendingInvitation[];
}) {
  const t = useTranslations("team");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const format = useFormatter();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function copy(inv: PendingInvitation) {
    const link = `${window.location.origin}/${locale}/invite/${inv.token}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(inv.id);
    } catch {
      // ignore: clipboard unavailable
    }
  }

  function revoke(id: string) {
    setError(null);
    startTransition(async () => {
      const res = await revokeInvitationAction(locale, agencyId, id);
      if (!res.ok) setError(res.error);
    });
  }

  return (
    <section className="flex flex-col gap-3" data-testid="pending-invitations">
      <h2 className="text-lg font-semibold">{t("pending.title")}</h2>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {te(error)}
        </p>
      )}
      {invitations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("pending.empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {invitations.map((inv) => (
            <li
              key={inv.id}
              data-testid={`invitation-${inv.email}`}
              className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
            >
              <div className="flex flex-col">
                <span className="font-medium">{inv.email}</span>
                <span className="text-xs text-muted-foreground">
                  {t(`roles.${inv.role}`)} · {t("pending.expires")}{" "}
                  {format.dateTime(new Date(inv.expiresAt), {
                    dateStyle: "medium",
                    timeZone: "UTC",
                  })}
                </span>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`copy-link-${inv.email}`}
                  onClick={() => copy(inv)}
                >
                  {copiedId === inv.id
                    ? t("inviteDialog.copied")
                    : t("pending.copyLink")}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={pending}
                  data-testid={`revoke-${inv.email}`}
                  onClick={() => revoke(inv.id)}
                >
                  {t("pending.revoke")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
