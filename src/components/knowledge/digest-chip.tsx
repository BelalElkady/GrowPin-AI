"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { retryDigestAction } from "@/lib/files/actions";
import type { DigestStatus } from "@/lib/knowledge/queries";

// The AI digest of a parsed file: pending, ready or failed, with a retry for editors.
export function DigestChip({
  kind,
  id,
  status,
  canEdit,
  testId,
}: {
  kind: "document" | "data";
  id: string;
  status: DigestStatus;
  canEdit: boolean;
  testId: string;
}) {
  const t = useTranslations("knowledge.digest");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  if (!status && !canEdit) return null;

  function retry() {
    startTransition(async () => {
      const res = await retryDigestAction(locale, kind, id);
      if (!res.ok) toast.error(te(res.error));
    });
  }

  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {status && <span data-testid={testId}>{t(status)}</span>}
      {canEdit && (status === "failed" || status === null) && (
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={retry} data-testid={`${testId}-retry`}>
          {status === "failed" ? t("retry") : t("request")}
        </Button>
      )}
    </span>
  );
}
