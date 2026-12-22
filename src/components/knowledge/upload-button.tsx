"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import {
  processDataFileAction,
  processDocumentAction,
} from "@/lib/files/actions";
import { DATA_KINDS } from "@/lib/files/constants";
import { classifyUpload, objectPath } from "@/lib/files/limits";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const selectClass =
  "h-8 w-full rounded-xl border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30";

// Storage reports a refused write (not an editor of this client) as a policy error.
export function storageErrorCode(e: { message?: string }): ErrorCode {
  const m = e.message ?? "";
  if (/row-level security|policy|unauthorized|forbidden/i.test(m))
    return "not_allowed";
  if (/exceeded|too large|payload/i.test(m)) return "file_too_large";
  return "unknown";
}

export function UploadButton({
  agencyId,
  clientId,
  kind,
}: {
  agencyId: string;
  clientId: string;
  kind: "document" | "data";
}) {
  const t = useTranslations("knowledge");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [dataKind, setDataKind] = useState<string>("other");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const isDoc = kind === "document";
  const prefix = isDoc ? "doc" : "data";

  function fail(code: ErrorCode) {
    setError(code);
    toast.error(te(code));
  }

  async function onFile(file: File) {
    setError(null);
    const checked = classifyUpload(file.name, file.size, kind);
    if (!checked.ok) return fail(checked.error);
    if (
      !isDoc &&
      periodStart !== "" &&
      periodEnd !== "" &&
      periodEnd < periodStart
    )
      return fail("invalid_input");
    setBusy(true);
    try {
      const path = objectPath(agencyId, clientId, checked.ext);
      const supabase = createSupabaseBrowserClient();
      const { error: uploadError } = await supabase.storage
        .from("client-files")
        .upload(path, file, { contentType: checked.contentType, upsert: false });
      if (uploadError) return fail(storageErrorCode(uploadError));
      const res = isDoc
        ? await processDocumentAction(locale, clientId, path, file.name)
        : await processDataFileAction(
            locale,
            clientId,
            path,
            file.name,
            dataKind,
            periodStart || null,
            periodEnd || null,
          );
      if (!res.ok) return fail(res.error);
    } catch {
      // A dropped connection or a failed server call: the row may exist, so it is refreshed below.
      fail("unknown");
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {!isDoc && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-48 flex-col gap-1">
            <Label htmlFor="data-kind">{t("upload.kind")}</Label>
            <select
              id="data-kind"
              data-testid="data-kind"
              className={selectClass}
              value={dataKind}
              disabled={busy}
              onChange={(e) => setDataKind(e.target.value)}
            >
              {DATA_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="data-period-start">{t("upload.periodStart")}</Label>
            <Input
              id="data-period-start"
              type="date"
              dir="ltr"
              value={periodStart}
              disabled={busy}
              onChange={(e) => setPeriodStart(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="data-period-end">{t("upload.periodEnd")}</Label>
            <Input
              id="data-period-end"
              type="date"
              dir="ltr"
              value={periodEnd}
              disabled={busy}
              onChange={(e) => setPeriodEnd(e.target.value)}
            />
          </div>
        </div>
      )}
      <div className="flex max-w-md flex-col gap-1">
        <Label htmlFor={`${prefix}-upload`}>
          {t(isDoc ? "documents.upload" : "dataFiles.upload")}
        </Label>
        <Input
          id={`${prefix}-upload`}
          data-testid={`${prefix}-upload`}
          type="file"
          accept={isDoc ? ".pdf,.docx,.pptx,.txt" : ".csv,.xlsx"}
          disabled={busy}
          onChange={(e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (file)
              void onFile(file)
                .catch(() => fail("unknown"))
                .finally(() => {
                  input.value = "";
                });
          }}
        />
        <p className="text-xs text-muted-foreground">
          {t(isDoc ? "documents.hint" : "dataFiles.hint")}
        </p>
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("upload.working")}
          </p>
        )}
        {error && (
          <p
            role="alert"
            data-testid="upload-error"
            className="text-sm text-destructive"
          >
            {te(error)}
          </p>
        )}
      </div>
    </div>
  );
}
