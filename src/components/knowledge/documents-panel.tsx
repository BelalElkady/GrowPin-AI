"use client";

import { useFormatter, useTranslations } from "next-intl";
import { DeleteFileButton } from "@/components/knowledge/delete-file-button";
import { UploadButton } from "@/components/knowledge/upload-button";
import type { DocumentItem } from "@/lib/knowledge/queries";

const PARSE_ERRORS = ["no_text", "corrupt", "too_many_rows", "unsupported"];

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
      return t(
        `parseErrors.${PARSE_ERRORS.includes(d.error ?? "") ? d.error : "corrupt"}`,
      );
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
                <span className="truncate text-sm font-medium">
                  {d.fileName}
                </span>
                <span className="text-xs text-muted-foreground">
                  <span data-testid={`doc-status-${d.fileName}`}>
                    {status(d)}
                  </span>
                  {d.pageCount !== null &&
                    ` · ${t("documents.pages", { count: d.pageCount })}`}
                  {` · ${format.number(d.sizeBytes / 1024, { maximumFractionDigits: 0 })} KB`}
                </span>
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
