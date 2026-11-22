"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import type { WebsiteItem } from "@/lib/knowledge/queries";
import { readWebsiteAction } from "@/lib/website/actions";

const REASONS = [
  "blocked",
  "unreachable",
  "not_html",
  "too_large",
  "timeout",
  "no_text",
] as const;
type Reason = (typeof REASONS)[number];
const asReason = (v: string | null): Reason | null =>
  REASONS.find((r) => r === v) ?? null;

export function WebsitePanel({
  clientId,
  initialUrl,
  website,
  canEdit,
}: {
  clientId: string;
  initialUrl: string | null;
  website: WebsiteItem | null;
  canEdit: boolean;
}) {
  const t = useTranslations("knowledge.website");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const format = useFormatter();
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl ?? "");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function read() {
    setError(null);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof readWebsiteAction>>;
      try {
        res = await readWebsiteAction(locale, clientId, url);
      } catch {
        res = { ok: false, error: "unknown" };
      }
      if (res.ok) router.refresh();
      // Announced once, by the inline alert below; no toast, which would read the same twice.
      else setError(res.error);
    });
  }

  // Only the reason code is translated and shown; nothing from the read itself reaches the page.
  const reason = website?.status === "failed" ? asReason(website.error) : null;
  const failedText =
    website?.status === "failed"
      ? t(`errors.${reason ?? "unreachable"}`)
      : null;
  const message =
    error === null ? failedText : error === "rate_limited" ? t("wait") : te(error);

  return (
    <div className="flex max-w-2xl flex-col gap-4" data-testid="website-panel">
      {canEdit && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="website-url">{t("urlLabel")}</Label>
          <div className="flex gap-2">
            <Input
              id="website-url"
              data-testid="website-url"
              type="url"
              dir="ltr"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
            />
            <Button
              type="button"
              disabled={pending || url.trim() === ""}
              onClick={read}
              data-testid="website-read"
            >
              {pending ? t("reading") : t("read")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("hint")}</p>
        </div>
      )}
      {message && (
        <p
          role="alert"
          data-testid="website-error"
          className="text-sm text-destructive"
        >
          {message}
        </p>
      )}
      {website?.status === "ok" && website.pages.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t("pagesTitle")}</h3>
          <ul className="flex flex-col gap-1" data-testid="website-pages">
            {website.pages.map((p) => (
              <li
                key={p.url}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"
              >
                {/* Plain text, never a link: the stored address is not trusted. */}
                <span className="min-w-0 max-w-full truncate" title={p.url}>
                  <bdi dir="ltr">{p.url}</bdi>
                </span>
                {p.fetchedAt && !Number.isNaN(Date.parse(p.fetchedAt)) && (
                  <span className="text-xs text-muted-foreground">
                    {format.dateTime(new Date(p.fetchedAt), {
                      dateStyle: "medium",
                      timeStyle: "short",
                      // Server (UTC) and browser render the same text: no hydration mismatch.
                      timeZone: "UTC",
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!website && (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}
    </div>
  );
}
