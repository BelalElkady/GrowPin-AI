"use client";

import { DownloadIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { downloadReportAction } from "@/lib/reports/download-actions";

function saveFile(fileName: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

// Files built on request: the same choices and rules as sharing, saved straight to the computer.
export function DownloadPanel({
  runId,
  versions,
  qaVerdict,
  calendarVersions,
  articleVersions,
  deck = true,
}: {
  runId: string;
  versions: number[];
  qaVerdict: string | null;
  // Versions that hold written calendar posts, and so can be had as a spreadsheet or a calendar file.
  calendarVersions: number[];
  // Versions that hold blog articles, and so can be had as a Word document.
  articleVersions: number[];
  // False until the agency has a brand kit, which the deck carries.
  deck?: boolean;
}) {
  const t = useTranslations("share.download");
  const ts = useTranslations("share");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [version, setVersion] = useState(versions[versions.length - 1]);
  const [appendices, setAppendices] = useState(false);
  const [override, setOverride] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const blocked = qaVerdict === "blocked";
  const needsOverride = qaVerdict !== "pass" && !blocked;

  const sheet = calendarVersions.includes(version);

  function download(format: "pptx" | "xlsx" | "docx" | "ics") {
    setError(null);
    startTransition(async () => {
      const res = await downloadReportAction(locale, runId, { version, appendices, override, format });
      if (!res.ok) return setError(res.error);
      saveFile(res.data.fileName, res.data.base64);
      router.refresh();
    });
  }

  if (blocked || (!deck && calendarVersions.length === 0)) return null;
  const disabled = pending || (needsOverride && !override);
  return (
    <section id="download" className="flex max-w-xl flex-col gap-3" data-testid="download-panel">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("intro")}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="download-version">{ts("version")}</Label>
        <select
          id="download-version"
          data-testid="download-version"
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
      {deck && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" data-testid="download-appendices" checked={appendices} onChange={(e) => setAppendices(e.target.checked)} />
          {ts("appendices")}
        </label>
      )}
      {qaVerdict === "not_checked" && (
        <p className="text-sm text-amber-700 dark:text-amber-300">{ts("notCheckedWarning")}</p>
      )}
      {needsOverride && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" data-testid="download-override" checked={override} onChange={(e) => setOverride(e.target.checked)} />
          {ts("overrideConfirm")}
        </label>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="download-error">
          {te(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {deck && (
          <Button type="button" disabled={disabled} onClick={() => download("pptx")} data-testid="download-pptx">
            <DownloadIcon className="size-4" aria-hidden />
            {pending ? t("creating") : t("pptx")}
          </Button>
        )}
        {articleVersions.includes(version) && (
          <Button type="button" variant={deck ? "outline" : "default"} disabled={disabled} onClick={() => download("docx")} data-testid="download-docx">
            <DownloadIcon className="size-4" aria-hidden />
            {pending ? t("creating") : t("docx")}
          </Button>
        )}
        {sheet && (
          <Button type="button" variant={deck ? "outline" : "default"} disabled={disabled} onClick={() => download("xlsx")} data-testid="download-xlsx">
            <DownloadIcon className="size-4" aria-hidden />
            {pending ? t("creating") : t("xlsx")}
          </Button>
        )}
        {sheet && (
          <Button type="button" variant="outline" disabled={disabled} onClick={() => download("ics")} data-testid="download-ics">
            <DownloadIcon className="size-4" aria-hidden />
            {pending ? t("creating") : t("ics")}
          </Button>
        )}
      </div>
      {sheet && <p className="text-xs text-muted-foreground">{t("icsNote")}</p>}
    </section>
  );
}
