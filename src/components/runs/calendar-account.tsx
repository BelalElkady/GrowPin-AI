"use client";

import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import type { ConnectedAccount } from "@/lib/clients/accounts";
import { connectAccountsHref, type ConnectError } from "@/lib/meta/origin";
import type { Channel } from "@/lib/reports/channels";

export type CalendarAccountProps = {
  agencyId: string;
  clientId: string;
  accounts: ConnectedAccount[];
  /** May connect accounts: editors, never support access (rule 7). */
  canConnect: boolean;
  /** The Meta app is set up on the server. */
  configured: boolean;
};

// Asked right after the channel: which account GrowPin reads before it plans the calendar. Connecting is
// offered, never required, as a calendar can be planned without it.
export function CalendarAccount({
  agencyId,
  clientId,
  accounts,
  canConnect,
  configured,
  channel,
  error,
  onConnect,
}: CalendarAccountProps & { channel: Channel; error: ConnectError | null; onConnect: () => void }) {
  const t = useTranslations("runs.calendar.account");
  const ta = useTranslations("accounts");
  const locale = useLocale();
  if (channel === "blog") return null;
  if (channel !== "instagram" && channel !== "facebook")
    return (
      <p className="text-xs text-muted-foreground" data-testid="cal-account-unsupported">
        {t("unsupported")}
      </p>
    );

  const platform = ta(`platform.${channel}`);
  const account = accounts.find((a) => a.platform === channel);
  const pageOnly = channel === "instagram" && !account && accounts.some((a) => a.platform === "facebook");
  const state = !account ? "none" : account.status;
  const action = !account ? "connect" : account.status === "expired" ? "reconnect" : "change";

  return (
    <section className="flex flex-col gap-2 rounded-xl border bg-muted/40 p-3 text-sm" data-testid="cal-account" data-state={state}>
      <h3 className="font-medium">{t("title", { platform })}</h3>
      {account && (
        <p className="flex flex-wrap items-center gap-2">
          <bdi className="font-semibold">{channel === "instagram" ? `@${account.handle}` : account.handle}</bdi>
          <Badge variant={account.status === "connected" ? "success" : "warning"}>{ta(account.status)}</Badge>
        </p>
      )}
      <p className="text-xs text-muted-foreground">{pageOnly ? ta("noInstagram") : t(state)}</p>
      {error && (
        <p role="alert" className="text-destructive" data-testid="cal-account-error">
          {ta(`errors.${error}`)}
        </p>
      )}
      {canConnect && configured && (
        <a
          href={connectAccountsHref({ agencyId, clientId, locale, from: "calendar" })}
          onClick={onConnect}
          className={buttonVariants({ size: "sm", variant: account?.status === "connected" ? "outline" : "default", className: "self-start" })}
          data-testid="cal-account-connect"
        >
          {t(action)}
        </a>
      )}
      {!configured && account?.status !== "connected" && (
        <p className="text-xs text-muted-foreground" data-testid="cal-account-not-configured">
          {ta("notConfigured")}
        </p>
      )}
      {account?.status !== "connected" && <p className="text-xs text-muted-foreground">{t("optional")}</p>}
    </section>
  );
}
