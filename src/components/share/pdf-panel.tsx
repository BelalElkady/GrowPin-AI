"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { pdfDownloadUrlAction, requestPdfExportAction } from "@/lib/pdf/actions";
import type { PdfExportRow } from "@/lib/pdf/queries";

export function PdfPanel({ runId, versions, qaVerdict, exports }: { runId: string; versions: number[]; qaVerdict: string | null; exports: PdfExportRow[] }) {
  const t = useTranslations("share.pdf");
  const ts = useTranslations("share");
  const te = useTranslations("errors");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [version, setVersion] = useState(versions[versions.length - 1]);
  const [appendices, setAppendices] = useState(false);
  const [override, setOverride] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const blocked = qaVerdict === "blocked";
  const needsOverride = qaVerdict !== "pass" && !blocked;
  const waiting = exports.some((e) => e.status === "queued" || e.status === "running");

  // A queued PDF is made by the worker within a minute or so; the list refreshes until it settles.
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [waiting, router]);

  function request() {
    setError(null);
    startTransition(async () => {
      const res = await requestPdfExportAction(locale, runId, { version, appendices, override });
      if (!res.ok) setError(res.error);
      router.refresh();
    });
  }

  function download(id: string) {
    setError(null);
    startTransition(async () => {
      const res = await pdfDownloadUrlAction(id);
      if (!res.ok) return setError(res.error);
      window.location.assign(res.data.url);
    });
  }

  if (blocked) return null;
  return (
    <section className="flex flex-col gap-4" data-testid="pdf-panel">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("intro")}</p>
      <form
        className="flex max-w-xl flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          request();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pdf-version">{ts("version")}</Label>
          <select
            id="pdf-version"
            data-testid="pdf-version"
            className="h-9 rounded-xl border border-input bg-transparent px-2 text-sm"
            value={version}
            onChange={(e) => setVersion(Number(e.target.value))}
          >
            {versions.map((v) => (
              <option key={v} value={v}>
                {v === 1 ? ts("versionOriginal") : ts("versionN", { n: v })}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" data-testid="pdf-appendices" checked={appendices} onChange={(e) => setAppendices(e.target.checked)} />
          {ts("appendices")}
        </label>
        {qaVerdict === "not_checked" && (
          <p className="text-sm text-amber-700 dark:text-amber-300">{ts("notCheckedWarning")}</p>
        )}
        {needsOverride && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" data-testid="pdf-override" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            {ts("overrideConfirm")}
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive" data-testid="pdf-error">
            {te(error)}
          </p>
        )}
        <Button type="submit" disabled={pending || (needsOverride && !override)} data-testid="pdf-create" className="self-start">
          {t("create")}
        </Button>
      </form>

      {exports.length > 0 && (
        <ul className="flex flex-col gap-2">
          {exports.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm" data-testid="pdf-row" data-status={e.status} data-export-id={e.id}>
              <span className="font-medium" data-testid="pdf-status">
                {t(`status.${e.status}`)}
              </span>
              <span>{e.version === 1 ? ts("versionOriginal") : ts("versionN", { n: e.version })}</span>
              {e.includeAppendices && <span>{ts("withAppendices")}</span>}
              <span className="text-muted-foreground">{format.dateTime(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
              {e.status === "failed" && <span className="text-destructive">{t("failed")}</span>}
              {e.status === "ready" && (
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => download(e.id)} data-testid="pdf-download">
                  {t("download")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
