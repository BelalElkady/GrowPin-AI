"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { createShareLinkAction, revokeShareLinkAction } from "@/lib/share/actions";
import type { ShareLinkRow } from "@/lib/share/queries";
import { linkStatus, shareUrl } from "@/lib/share/status";

export function ShareManager({
  runId,
  language,
  siteUrl,
  versions,
  qaVerdict,
  links,
}: {
  runId: string;
  language: string;
  siteUrl: string;
  versions: number[];
  qaVerdict: string | null;
  links: ShareLinkRow[];
}) {
  const t = useTranslations("share");
  const te = useTranslations("errors");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const latest = versions[versions.length - 1];
  const [version, setVersion] = useState(latest);
  const [appendices, setAppendices] = useState(false);
  const [expiresOn, setExpiresOn] = useState("");
  const [override, setOverride] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const blocked = qaVerdict === "blocked";
  const needsOverride = qaVerdict !== "pass" && !blocked;

  function create() {
    setError(null);
    setCreated(null);
    startTransition(async () => {
      const res = await createShareLinkAction(locale, runId, {
        version,
        appendices,
        expiresOn: expiresOn || null,
        override,
      });
      if (!res.ok) return setError(res.error);
      setCreated(shareUrl(siteUrl, language, res.data.token));
      router.refresh();
    });
  }

  async function copy(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
    } catch {
      // No clipboard access: select the link so it can be copied by hand.
      (document.getElementById(`share-url-${id}`) as HTMLInputElement | null)?.select();
    }
  }

  function revoke(id: string) {
    startTransition(async () => {
      const res = await revokeShareLinkAction(locale, id);
      if (!res.ok) setError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {blocked ? (
        <p className="text-sm text-destructive" data-testid="share-blocked">
          {t("blocked")}
        </p>
      ) : (
        <form
          className="flex max-w-xl flex-col gap-4"
          data-testid="share-form"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="share-version">{t("version")}</Label>
            <select
              id="share-version"
              data-testid="share-version"
              className="h-9 rounded-xl border border-input bg-transparent px-2 text-sm"
              value={version}
              onChange={(e) => setVersion(Number(e.target.value))}
            >
              {versions.map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? t("versionOriginal") : t("versionN", { n: v })}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="share-appendices"
              checked={appendices}
              onChange={(e) => setAppendices(e.target.checked)}
            />
            {t("appendices")}
          </label>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="share-expires">{t("expires")}</Label>
            <Input
              id="share-expires"
              data-testid="share-expires"
              type="date"
              dir="ltr"
              value={expiresOn}
              onChange={(e) => setExpiresOn(e.target.value)}
              className="w-48"
            />
          </div>
          {needsOverride && (
            <div className="rounded-lg border border-amber-500/50 p-3 text-sm" data-testid="share-warning">
              <p className="mb-2">{t(qaVerdict === "not_checked" ? "notCheckedWarning" : "overrideWarning")}</p>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  data-testid="share-override"
                  checked={override}
                  onChange={(e) => setOverride(e.target.checked)}
                />
                {t("overrideConfirm")}
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive" data-testid="share-error">
              {te(error)}
            </p>
          )}
          <Button type="submit" disabled={pending || (needsOverride && !override)} data-testid="share-create" className="self-start">
            {t("create")}
          </Button>
          {created && (
            <div className="flex flex-col gap-1" data-testid="share-created">
              <Label htmlFor="share-new-url">{t("newLink")}</Label>
              <Input
                id="share-new-url"
                readOnly
                dir="ltr"
                value={created}
                onFocus={(e) => e.currentTarget.select()}
                data-testid="share-new-url"
              />
            </div>
          )}
        </form>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("links")}</h2>
        {links.length === 0 && <p className="text-sm text-muted-foreground">{t("noLinks")}</p>}
        {links.map((l) => {
          const status = linkStatus(l);
          return (
            <div
              key={l.id}
              className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
              data-testid="share-link-row"
              data-status={status}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium" data-testid="share-link-status">
                  {t(`status.${status}`)}
                </span>
                <span>{l.version === 1 ? t("versionOriginal") : t("versionN", { n: l.version })}</span>
                {l.includeAppendices && <span>{t("withAppendices")}</span>}
                {l.qaOverride && <span className="text-amber-700 dark:text-amber-300">{t("overridden")}</span>}
                <span className="text-muted-foreground">
                  {l.expiresAt
                    ? t("expiresOn", { date: format.dateTime(new Date(l.expiresAt), { dateStyle: "medium" }) })
                    : t("noExpiry")}
                </span>
                <span className="text-muted-foreground" data-testid="share-link-opened">
                  {l.lastOpenedAt
                    ? t("opened", {
                        count: l.openCount,
                        date: format.dateTime(new Date(l.lastOpenedAt), { dateStyle: "medium", timeStyle: "short" }),
                      })
                    : t("neverOpened")}
                </span>
              </div>
              {status === "active" && (
                <div className="flex items-center gap-2">
                  <Input
                    id={`share-url-${l.id}`}
                    readOnly
                    dir="ltr"
                    value={shareUrl(siteUrl, language, l.token)}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label={t("newLink")}
                    data-testid="share-link-url"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => copy(l.id, shareUrl(siteUrl, language, l.token))}
                    data-testid={`share-copy-${l.id}`}
                  >
                    {copiedId === l.id ? t("copied") : t("copy")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => revoke(l.id)}
                    data-testid={`share-revoke-${l.id}`}
                  >
                    {t("revoke")}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
