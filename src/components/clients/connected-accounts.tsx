"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Link, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { choosePageAction, type ConnectedAccount, disconnectAccountAction } from "@/lib/clients/accounts";
import type { ErrorCode } from "@/lib/errors";
import type { MetaAccess } from "@/lib/meta/env";
import { accountsHref } from "@/lib/projects/setup";

// The codes /api/meta/callback and the choose page send back in `?account_error=`.
const CONNECT_ERRORS = ["denied", "state", "not_allowed", "no_page", "exchange_failed", "expired_choice"] as const;
type ConnectError = (typeof CONNECT_ERRORS)[number];

// The client's Facebook Page and the Instagram account linked to it. Editors connect both through one
// Facebook sign-in (a plain link to /api/meta/connect) and disconnect here; viewers and support access see the list only.
export function ConnectedAccounts({
  agencyId,
  clientId,
  accounts,
  canEdit,
  access,
  from = "profile",
}: {
  agencyId: string;
  clientId: string;
  accounts: ConnectedAccount[];
  canEdit: boolean;
  /** Off: Meta is not set up. Pending: only test agencies may connect until Meta approves the app. */
  access: MetaAccess;
  /** Where Meta's sign-in brings the person back to. */
  from?: "setup" | "profile";
}) {
  const t = useTranslations("accounts");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [confirming, setConfirming] = useState<ConnectedAccount | null>(null);
  const [actionError, setActionError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const rawError = searchParams.get("account_error");
  const connectError = CONNECT_ERRORS.includes(rawError as ConnectError) ? (rawError as ConnectError) : null;
  const error = actionError ? te(actionError) : connectError ? t(`errors.${connectError}`) : null;

  const connectHref = `/api/meta/connect?${new URLSearchParams({ agency: agencyId, client: clientId, locale, from })}`;
  const has = (platform: string) => accounts.some((a) => a.platform === platform);
  const canConnect = canEdit && access === "open";

  function disconnect() {
    if (!confirming) return;
    const id = confirming.id;
    setConfirming(null);
    setActionError(null);
    startTransition(async () => {
      const res = await disconnectAccountAction(locale, id);
      if (!res.ok) setActionError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3" data-testid="client-accounts">
      <p className="text-sm text-muted-foreground">
        {t("intro")}{" "}
        <Link href="/privacy#accounts" target="_blank" className="text-foreground underline underline-offset-4" data-testid="accounts-privacy">
          {t("privacy")}
        </Link>
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="account-error">
          {error}
        </p>
      )}
      {access !== "open" && (
        <p className="text-sm text-muted-foreground" data-testid="accounts-not-configured" data-access={access}>
          {t(access === "off" ? "notConfigured" : "notAvailableYet")}
        </p>
      )}
      {accounts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {accounts.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm"
              data-testid="account-item"
              data-platform={a.platform}
              data-status={a.status}
            >
              <span className="font-medium">{t(`platform.${a.platform}`)}</span>
              <bdi className="font-semibold">{a.platform === "instagram" ? `@${a.handle}` : a.handle}</bdi>
              {a.displayName && a.displayName !== a.handle && (
                <bdi className="text-muted-foreground">{a.displayName}</bdi>
              )}
              <Badge variant={a.status === "connected" ? "success" : "warning"}>{t(a.status)}</Badge>
              {canEdit && (
                <span className="ms-auto flex items-center gap-2">
                  {a.status === "expired" && access === "open" && (
                    <a href={connectHref} className={buttonVariants({ size: "sm" })} data-testid="account-reconnect">
                      {t("reconnect")}
                    </a>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    data-testid="account-disconnect"
                    onClick={() => setConfirming(a)}
                  >
                    {t("disconnect")}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && has("facebook") && !has("instagram") && (
        <p className="text-sm text-muted-foreground" data-testid="accounts-no-instagram">
          {t("noInstagram")}
        </p>
      )}
      {canConnect && !(has("facebook") && has("instagram")) && (
        <div>
          <a href={connectHref} className={buttonVariants({ variant: "outline" })} data-testid="account-connect">
            {t(accounts.length > 0 ? "connectAgain" : "connect")}
          </a>
        </div>
      )}
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("disconnect")}</DialogTitle>
            <DialogDescription>
              {t.rich("disconnectConfirm", {
                handle: confirming?.handle ?? "",
                bdi: (chunks) => <bdi>{chunks}</bdi>,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {tc("cancel")}
              </Button>
            </DialogClose>
            <Button type="button" variant="destructive" disabled={pending} data-testid="account-disconnect-confirm" onClick={disconnect}>
              {t("disconnect")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// After a Facebook sign-in that found several Pages: the person picks the client's Page. Only ids
// and names reach the browser, with the Instagram account that comes with each Page; the Page tokens wait in the database until the choice is made.
export function ChoosePage({
  agencyId,
  choiceId,
  pages,
  from,
}: {
  agencyId: string;
  choiceId: string;
  pages: { id: string; name: string; instagram: string | null }[];
  from: "setup" | "profile";
}) {
  const t = useTranslations("accounts");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function choose() {
    if (!selected) return;
    setError(null);
    startTransition(async () => {
      const res = await choosePageAction(locale, choiceId, selected);
      if (res.ok) router.push(accountsHref(agencyId, res.data.clientId, from));
      else setError(res.error);
    });
  }

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{t("choosePage.title")}</legend>
        {pages.map((p) => (
          <label
            key={p.id}
            className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm has-checked:border-primary"
            data-testid="account-page-option"
          >
            <input
              type="radio"
              name="page"
              value={p.id}
              checked={selected === p.id}
              onChange={() => setSelected(p.id)}
            />
            <span className="flex flex-col">
              <bdi className="font-medium">{p.name}</bdi>
              <span className="text-xs text-muted-foreground">
                {p.instagram
                  ? t.rich("choosePage.instagram", { handle: `@${p.instagram}`, bdi: (chunks) => <bdi>{chunks}</bdi> })
                  : t("choosePage.noInstagram")}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="account-error">
          {/* invalid_input here means the choice is gone: expired, or already used. */}
          {error === "invalid_input" ? t("errors.expired_choice") : te(error)}
        </p>
      )}
      <div>
        <Button type="button" disabled={!selected || pending} data-testid="account-page-choose" onClick={choose}>
          {t("choosePage.choose")}
        </Button>
      </div>
    </div>
  );
}
