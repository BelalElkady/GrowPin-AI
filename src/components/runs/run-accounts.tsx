"use client";

import { useTranslations } from "next-intl";
import { ConnectAccountsLink } from "@/components/clients/account-sign-in";
import { SocialLinks, type SocialLinksProps } from "@/components/runs/social-links";
import { Badge } from "@/components/ui/badge";
import type { ConnectedAccount } from "@/lib/clients/accounts";
import type { MetaAccess } from "@/lib/meta/env";
import type { ConnectError } from "@/lib/meta/links";
import type { MetaPlatform } from "@/lib/meta/oauth";

// How the client's social presence is given: a connected account GrowPin reads, or links it does not open.
export const SOCIAL_MODES = ["connect", "links"] as const;
export type SocialMode = (typeof SOCIAL_MODES)[number];

export type RunAccountsProps = {
  agencyId: string;
  clientId: string;
  accounts: ConnectedAccount[];
  /** May connect accounts: editors, never support access (rule 7). */
  canConnect: boolean;
  access: MetaAccess;
};

// Asked before work that starts from the client's social accounts: which ones GrowPin will read. Connecting
// is offered, never required, as the work can be done without it.
export function RunAccounts({
  agencyId,
  clientId,
  accounts,
  canConnect,
  access,
  platforms,
  maybe = false,
  error,
  links,
  mode = "connect",
  onMode,
}: RunAccountsProps & {
  /** The platforms this work reads. */
  platforms: MetaPlatform[];
  /** Only read if the work turns out to need Marketing. */
  maybe?: boolean;
  error: ConnectError | null;
  /** The links that may be given instead of connecting. */
  links?: SocialLinksProps;
  mode?: SocialMode;
  onMode?: (mode: SocialMode) => void;
}) {
  const t = useTranslations("runs.accounts");
  const ta = useTranslations("accounts");
  const used = platforms.flatMap((p) => accounts.filter((a) => a.platform === p));
  const state = used.length === 0 ? "none" : used.some((a) => a.status === "expired") ? "expired" : "connected";
  // Instagram comes with its Page, so a connected Page without one needs another explanation.
  const pageOnly = platforms.includes("instagram") && accounts.some((a) => a.platform === "facebook") && !accounts.some((a) => a.platform === "instagram");
  const offer = canConnect && access === "open";
  // Links stand in for an account that is not connected. Where connecting is not possible they are the only way.
  const askLinks = !!links && state !== "connected";
  const byLinks = askLinks && (!offer || mode === "links");

  return (
    <section className="flex flex-col gap-2 rounded-xl border bg-muted/40 p-4 text-sm" data-testid="run-accounts" data-state={state}>
      <h3 className="font-semibold">{platforms.length === 1 ? t("titleOne", { platform: ta(`platform.${platforms[0]}`) }) : t("title")}</h3>
      {used.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {used.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2" data-testid="run-account" data-platform={a.platform}>
              <span>{ta(`platform.${a.platform}`)}</span>
              <bdi className="font-semibold">{a.platform === "instagram" ? `@${a.handle}` : a.handle}</bdi>
              <Badge variant={a.status === "connected" ? "success" : "warning"}>{ta(a.status)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {!(state === "none" && pageOnly) && <p className="text-xs text-muted-foreground">{t(state)}</p>}
      {pageOnly && <p className="text-xs text-muted-foreground">{ta("noInstagram")}</p>}
      {maybe && <p className="text-xs text-muted-foreground">{t("maybe")}</p>}
      {error && (
        <p role="alert" className="text-destructive" data-testid="run-accounts-error">
          {ta(`errors.${error}`)}
        </p>
      )}
      {askLinks && offer && (
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">{t("modeLegend")}</legend>
          {SOCIAL_MODES.map((m) => (
            <label
              key={m}
              data-testid={`run-social-mode-${m}`}
              className="flex cursor-pointer items-start gap-2 rounded-xl border bg-card p-3 has-checked:border-primary has-checked:bg-primary/8 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            >
              <input type="radio" name="socialMode" value={m} checked={mode === m} onChange={() => onMode?.(m)} className="mt-0.5 accent-primary" />
              <span className="flex min-w-0 flex-col items-start gap-1">
                <span className="font-semibold">{t(`mode.${m}`)}</span>
                <Badge variant={m === "connect" ? "success" : "warning"}>{t(`accuracy.${m}`)}</Badge>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {byLinks && links && <SocialLinks {...links} />}
      {offer && !byLinks && (
        <>
          <ConnectAccountsLink
            agencyId={agencyId}
            clientId={clientId}
            label={t(state === "none" ? "connect" : state === "expired" ? "reconnect" : "change")}
            size="sm"
            variant={state === "connected" ? "outline" : "default"}
            data-testid="run-accounts-connect"
          />
          <p className="text-xs text-muted-foreground">{t("newTab")}</p>
        </>
      )}
      {state !== "connected" && (
        <p className="text-xs text-muted-foreground" data-testid="run-accounts-optional">
          {access === "open" ? t("optional") : ta(access === "off" ? "notConfigured" : "notAvailableYet")}
        </p>
      )}
    </section>
  );
}
