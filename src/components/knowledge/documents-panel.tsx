"use client";

import { useFormatter, useTranslations } from "next-intl";
import { DeleteFileButton } from "@/components/knowledge/delete-file-button";
import { DigestChip } from "@/components/knowledge/digest-chip";
import { UploadButton } from "@/components/knowledge/upload-button";
import { parseErrorKey } from "@/lib/files/constants";
import { formatSize } from "@/lib/files/format-size";
import type { DocumentItem } from "@/lib/knowledge/queries";

export function DocumentsPanel({
  agencyId,
  clientId,
  documents,
  canEdit,
}: {
  agencyId: string;
  clientId: string;
  documents: DocumentItem[];
  canEdit: boolean;
}) {
  const t = useTranslations("knowledge");
  const format = useFormatter();

  function status(d: DocumentItem): string {
    if (d.status === "parsed") return t("documents.ready");
    if (d.status === "failed")
      return t(`parseErrors.${parseErrorKey(d.error)}`);
    return t("documents.pending");
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4" data-testid="documents-panel">
      {canEdit && (
        <UploadButton agencyId={agencyId} clientId={clientId} kind="document" />
      )}
      {documents.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("documents.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {documents.map((d) => (
            <li
              key={d.id}
              data-testid={`doc-row-${d.fileName}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span
                  className="truncate text-sm font-medium"
                  title={d.fileName}
                >
                  <bdi>{d.fileName}</bdi>
                </span>
                <span className="text-xs text-muted-foreground">
                  <span data-testid={`doc-status-${d.fileName}`}>
                    {status(d)}
                  </span>
                  {d.pageCount !== null &&
                    ` · ${t("documents.pages", { count: d.pageCount })}`}
                  {` · ${formatSize(format, d.sizeBytes)}`}
                </span>
                {d.stale && (
                  <span
                    data-testid={`doc-stale-${d.fileName}`}
                    className="text-xs text-muted-foreground"
                  >
                    {t("documents.stale")}
                  </span>
                )}
                {d.status === "parsed" && (
                  <DigestChip
                    kind="document"
                    id={d.id}
                    status={d.digest}
                    canRetry={d.digestRetry}
                    canEdit={canEdit}
                    testId={`doc-digest-${d.fileName}`}
                  />
                )}
              </div>
              {canEdit && (
                <DeleteFileButton
                  kind="document"
                  id={d.id}
                  fileName={d.fileName}
                  testId={`doc-delete-${d.fileName}`}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
