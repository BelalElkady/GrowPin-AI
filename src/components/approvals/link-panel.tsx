"use client";

import { MessageCircleIcon } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { usePoll } from "@/components/approvals/use-poll";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/routing";
import { approvalLinkAction, retryPreviewsAction, withdrawApprovalLinkAction } from "@/lib/approvals/actions";
import type { ApprovalLink } from "@/lib/approvals/queries";
import type { ActionResult, ErrorCode } from "@/lib/errors";

const EVERY_MS = 3000;

// One approval link: its address to copy or send, whether the client can open it yet, and the way to
// withdraw it. It reads itself again until the designs are ready. `initial` is null when the link
// has just been made and could not be read back.
export function LinkPanel({ linkId, initial, zone, canEdit }: { linkId: string; initial: ApprovalLink | null; zone: string; canEdit: boolean }) {
  const t = useTranslations("approvals.link");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  // What the page reads later replaces what was read here.
  const [shown, setShown] = useState({ initial, link: initial });
  if (shown.initial !== initial) setShown({ initial, link: initial });
  const link = shown.link;
  const [error, setError] = useState<ErrorCode | null>(null);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const [reading, startReading] = useTransition();
  const address = useRef<HTMLInputElement>(null);

  const read = async () => {
    const next = await approvalLinkAction(linkId).catch(() => null);
    if (next) setShown((s) => ({ ...s, link: next }));
  };
  const waiting = !link || (link.state === "live" && link.preview === "preparing");
  usePoll(waiting && !reading && !pending, EVERY_MS, () => startReading(read));

  function change(action: () => Promise<ActionResult>) {
    setError(null);
    startTransition(async () => {
      const res = await action().catch((): ActionResult => ({ ok: false, error: "unknown" }));
      if (!res.ok) setError(res.error);
      setAsking(false);
      await read();
    });
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // No clipboard access: select the address so it can be copied by hand.
      address.current?.select();
    }
  }

  if (!link) return <p role="status">{tc("loading")}</p>;
  return (
    <div className="flex min-w-0 flex-col gap-3 text-sm" data-testid="approval-link" data-state={link.state} data-preview={link.preview}>
      <p className="flex flex-wrap gap-x-3 gap-y-1">
        <span className="font-medium">{t.rich("to", { name: link.contactName, bdi: (chunks) => <bdi>{chunks}</bdi> })}</span>
        <span className="text-muted-foreground" data-testid="approval-link-answered">
          {t("answered", { answered: link.answered, total: link.total })}
        </span>
      </p>
      {link.state !== "live" ? (
        <p role="status">{t(`ended.${link.state}`)}</p>
      ) : (
        <>
          <p role="status" className={link.preview === "failed" ? "text-destructive" : "text-muted-foreground"} data-testid="approval-link-preview">
            {t(`preview.${link.preview}`)}
          </p>
          {canEdit && link.preview === "failed" && (
            <Button type="button" size="sm" variant="outline" className="self-start" disabled={pending} onClick={() => change(() => retryPreviewsAction(locale, link.id))} data-testid="approval-link-retry">
              {t("retry")}
            </Button>
          )}
          {link.access && (
            <>
              <Input ref={address} readOnly dir="ltr" value={link.access.url} aria-label={t("address")} onFocus={(e) => e.currentTarget.select()} data-testid="approval-link-url" />
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => copy(link.access!.url)} data-testid="approval-link-copy">
                  <span aria-live="polite">{t(copied ? "copied" : "copy")}</span>
                </Button>
                <Button asChild variant="outline">
                  <a href={link.access.whatsapp} target="_blank" rel="noopener noreferrer" data-testid="approval-link-whatsapp">
                    <MessageCircleIcon aria-hidden />
                    {t("whatsapp")}
                  </a>
                </Button>
              </div>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            {t("expires", { date: format.dateTime(new Date(link.expiresAt), { dateStyle: "medium", timeStyle: "short", timeZone: zone }) })}
          </p>
          {canEdit &&
            (asking ? (
              <div className="flex flex-col gap-2 rounded-xl border p-3">
                <p>{t("withdrawConfirm")}</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => change(() => withdrawApprovalLinkAction(locale, link.id))} data-testid="approval-link-withdraw-confirm">
                    {t("withdrawYes")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setAsking(false)}>
                    {t("withdrawNo")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" size="sm" variant="destructive" className="self-start" onClick={() => setAsking(true)} data-testid="approval-link-withdraw">
                {t("withdraw")}
              </Button>
            ))}
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {te(error)}
        </p>
      )}
    </div>
  );
}
