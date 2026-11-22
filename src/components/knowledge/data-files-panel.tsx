"use client";

import { useFormatter, useTranslations } from "next-intl";
import { DeleteFileButton } from "@/components/knowledge/delete-file-button";
import { DigestChip } from "@/components/knowledge/digest-chip";
import { UploadButton } from "@/components/knowledge/upload-button";
import { DATA_KINDS, parseErrorKey } from "@/lib/files/constants";
import { formatSize } from "@/lib/files/format-size";
import type { DataFileItem } from "@/lib/knowledge/queries";

type Column = NonNullable<DataFileItem["summary"]>["columns"][number];

// Shows only the masked summary and preview: raw values of personal columns never reach here.
export function DataFilesPanel({
  agencyId,
  clientId,
  files,
  canEdit,
}: {
  agencyId: string;
  clientId: string;
  files: DataFileItem[];
  canEdit: boolean;
}) {
  const t = useTranslations("knowledge");
  const format = useFormatter();

  function status(f: DataFileItem): string {
    if (f.status === "parsed") return t("dataFiles.ready");
    if (f.status === "failed")
      return t(`parseErrors.${parseErrorKey(f.error)}`);
    return t("dataFiles.pending");
  }

  function columnLine(c: Column): string | null {
    if (c.masked) return null;
    if (c.type === "number" && c.total !== undefined)
      return t("dataFiles.columnNumber", {
        name: c.name,
        total: format.number(c.total, { maximumFractionDigits: 6 }),
      });
    if (c.type === "date" && c.min && c.max)
      return t("dataFiles.columnDate", {
        name: c.name,
        min: c.min,
        max: c.max,
      });
    return t("dataFiles.columnText", {
      name: c.name,
      distinct: c.distinct ?? 0,
    });
  }

  return (
    <div
      className="flex max-w-3xl flex-col gap-4"
      data-testid="data-files-panel"
    >
      {canEdit && (
        <UploadButton agencyId={agencyId} clientId={clientId} kind="data" />
      )}
      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("dataFiles.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {files.map((f) => (
            <li
              key={f.id}
              data-testid={`data-row-${f.fileName}`}
              className="flex flex-col gap-2 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className="truncate text-sm font-medium"
                    title={f.fileName}
                  >
                    <bdi>{f.fileName}</bdi>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {(DATA_KINDS as readonly string[]).includes(f.kind)
                      ? t(`kinds.${f.kind}`)
                      : f.kind}
                    {f.periodStart &&
                      f.periodEnd &&
                      ` · ${t("dataFiles.period", { start: f.periodStart, end: f.periodEnd })}`}
                    {` · ${formatSize(format, f.sizeBytes)} · `}
                    <span data-testid={`data-status-${f.fileName}`}>
                      {status(f)}
                    </span>
                  </span>
                  {f.stale && (
                    <span
                      data-testid={`data-stale-${f.fileName}`}
                      className="text-xs text-muted-foreground"
                    >
                      {t("dataFiles.stale")}
                    </span>
                  )}
                  {f.status === "parsed" && (
                    <DigestChip
                      kind="data"
                      id={f.id}
                      status={f.digest}
                    canRetry={f.digestRetry}
                      canEdit={canEdit}
                      testId={`data-digest-${f.fileName}`}
                    />
                  )}
                </div>
                {canEdit && (
                  <DeleteFileButton
                    kind="data"
                    id={f.id}
                    fileName={f.fileName}
                    testId={`data-delete-${f.fileName}`}
                  />
                )}
              </div>
              {f.status === "parsed" && f.summary && (
                <div
                  data-testid={`data-summary-${f.fileName}`}
                  className="flex flex-col gap-1 text-sm"
                >
                  <p className="font-medium">
                    {t("dataFiles.rows", { count: f.summary.rowCount })}
                  </p>
                  <ul className="list-disc ps-5 text-muted-foreground">
                    {f.summary.columns.map((c, i) => {
                      const line = columnLine(c);
                      return line ? <li key={i}>{line}</li> : null;
                    })}
                  </ul>
                </div>
              )}
              {f.status === "parsed" && f.maskedColumns.length > 0 && (
                <p
                  data-testid={`data-masked-${f.fileName}`}
                  className="text-sm text-muted-foreground"
                >
                  {t("dataFiles.masked")}: {f.maskedColumns.join(", ")}
                </p>
              )}
              {f.status === "parsed" && f.preview && f.preview.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-sm">
                    {t("dataFiles.preview")}
                  </summary>
                  <div className="mt-2 overflow-x-auto">
                    <table
                      className="w-full text-start text-xs"
                      data-testid={`data-preview-${f.fileName}`}
                    >
                      <thead>
                        <tr>
                          {f.preview[0].map((h, i) => (
                            <th
                              key={i}
                              className="px-2 py-1 text-start font-medium"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {f.preview.slice(1).map((r, ri) => (
                          <tr key={ri}>
                            {r.map((c, ci) => (
                              <td key={ci} className="px-2 py-1">
                                {c}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
