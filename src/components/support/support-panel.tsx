"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { grantSupportAccessAction, revokeSupportAccessAction } from "@/lib/support/actions";
import { SUPPORT_HOURS } from "@/lib/support/hours";
import type { SupportGrantRow } from "@/lib/support/queries";

// Owners decide whether GrowPin support may look at a client: for how long, and when to stop.
export function SupportPanel({ clientId, grants }: { clientId: string; grants: SupportGrantRow[] }) {
  const t = useTranslations("support.panel");
  const te = useTranslations("errors");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [hours, setHours] = useState<number>(72);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const [now] = useState(() => Date.now());
  const status = (g: SupportGrantRow) => (g.revokedAt ? "revoked" : new Date(g.expiresAt).getTime() <= now ? "expired" : "active");
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  function act(fn: () => Promise<{ ok: boolean; error?: ErrorCode }>) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if (!res.ok && res.error) setError(res.error);
      router.refresh();
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border p-4" data-testid="support-panel">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("intro")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("duration")}
          <select
            data-testid="support-hours"
            className="h-9 rounded-lg border border-input bg-transparent px-2"
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          >
            {SUPPORT_HOURS.map((h) => (
              <option key={h} value={h}>
                {t(`hours.${h}`)}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" disabled={pending} data-testid="support-grant" onClick={() => act(() => grantSupportAccessAction(locale, clientId, hours))}>
          {t("grant")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="support-error">
          {te(error)}
        </p>
      )}
      {grants.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="support-grants">
          {grants.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-3 rounded border p-2 text-sm" data-testid="support-grant-row" data-status={status(g)}>
              <span className="font-medium">{t(`status.${status(g)}`)}</span>
              <span className="text-muted-foreground">{t("until", { date: when(g.expiresAt) })}</span>
              <span className="text-muted-foreground" data-testid="support-views">
                {g.views === 0 ? t("noViews") : t("views", { count: g.views, date: when(g.lastViewedAt ?? g.createdAt) })}
              </span>
              {status(g) === "active" && (
                <Button type="button" size="sm" variant="outline" disabled={pending} data-testid={`support-revoke-${g.id}`} onClick={() => act(() => revokeSupportAccessAction(locale, g.id))}>
                  {t("revoke")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
