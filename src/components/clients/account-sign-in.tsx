"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { clientTabHref } from "@/lib/clients/tabs";
import { type ConnectError, connectAccountsHref } from "@/lib/meta/links";

// Tabs of this site tell each other how a sign-in ended. The two tabs share nothing else: the site's opener
// policy cuts the link between them once the new one goes to Facebook.
const CHANNEL = "growpin:accounts";
type Ended = { clientId: string; error: ConnectError | null };

// Opens Facebook's sign-in in a new tab, so the page it is asked from keeps everything typed on it.
export function ConnectAccountsLink({
  agencyId,
  clientId,
  label,
  ...look
}: { agencyId: string; clientId: string; label: string } & Pick<ComponentProps<typeof Button>, "variant" | "size"> & { "data-testid"?: string }) {
  const t = useTranslations("accounts");
  const locale = useLocale();
  return (
    <a
      href={connectAccountsHref(agencyId, clientId, locale)}
      target="_blank"
      rel="noopener"
      className={buttonVariants({ variant: look.variant, size: look.size, className: "self-start" })}
      data-testid={look["data-testid"]}
    >
      {label}
      <ExternalLinkIcon aria-hidden className="size-4" />
      <span className="sr-only">{t("newTab")}</span>
    </a>
  );
}

// Shows the project's accounts again once a sign-in for it ends in another tab, and says why one failed.
export function useAccountSignIn(clientId: string): ConnectError | null {
  const router = useRouter();
  const [error, setError] = useState<ConnectError | null>(null);
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }: MessageEvent<Ended>) => {
      if (data.clientId !== clientId) return;
      setError(data.error);
      router.refresh();
    };
    return () => channel.close();
  }, [clientId, router]);
  return error;
}

// The last page of the sign-in's tab.
export function AccountSignInDone({ agencyId, clientId, error }: { agencyId: string; clientId: string; error: ConnectError | null }) {
  const t = useTranslations("accounts");
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({ clientId, error } satisfies Ended);
    channel.close();
  }, [clientId, error]);
  return (
    <div className="flex max-w-xl flex-col items-start gap-4" data-testid="account-done" data-result={error ?? "ok"}>
      {error ? (
        <p role="alert" className="text-sm text-destructive" data-testid="account-error">
          {t(`errors.${error}`)}
        </p>
      ) : (
        <p className="text-sm">{t("done.body")}</p>
      )}
      <p className="text-sm text-muted-foreground">{t("done.close")}</p>
      {error && <ConnectAccountsLink agencyId={agencyId} clientId={clientId} label={t("connectAgain")} />}
      <Link href={clientTabHref(agencyId, clientId, "profile", "client-accounts")} className="text-sm underline underline-offset-4">
        {t("done.project")}
      </Link>
    </div>
  );
}
