"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { deleteFileAction } from "@/lib/files/actions";

export function DeleteFileButton({
  kind,
  id,
  fileName,
  testId,
}: {
  kind: "document" | "data";
  id: string;
  fileName: string;
  testId: string;
}) {
  const t = useTranslations("knowledge");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorCode | null>(null);
  const ns = kind === "document" ? "documents" : "dataFiles";

  function remove() {
    setError(null);
    startTransition(async () => {
      const res = await deleteFileAction(locale, kind, id);
      if (!res.ok) {
        setError(res.error);
        toast.error(te(res.error));
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={remove}
        data-testid={testId}
        aria-label={t(`${ns}.deleteLabel`, { name: fileName })}
      >
        {t(`${ns}.delete`)}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {te(error)}
        </p>
      )}
    </div>
  );
}
