"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { activatePromptAction } from "@/lib/admin/actions";
import type { PromptVersionRow } from "@/lib/admin/queries";

export function VersionHistory({
  agentKey,
  versions,
  activeVersion,
}: {
  agentKey: string;
  versions: PromptVersionRow[];
  activeVersion: number | null;
}) {
  const t = useTranslations("admin");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function activate(v: number) {
    setError(null);
    start(async () => {
      const r = await activatePromptAction(locale, agentKey, v);
      if (r.ok) toast.success(t("history.activated", { version: v }));
      else setError(te(r.error));
    });
  }

  return (
    <section
      data-testid="version-history"
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <h2 className="text-lg font-semibold">{t("history.title")}</h2>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {versions.map((v) => {
          const isActive = v.version === activeVersion;
          const older = activeVersion !== null && v.version < activeVersion;
          return (
            <li
              key={v.version}
              data-testid={`version-${v.version}`}
              className="flex flex-col gap-2 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t("history.version", { version: v.version })}</span>
                {isActive && (
                  <Badge data-testid={`version-active-${v.version}`}>
                    {t("history.activeBadge")}
                  </Badge>
                )}
                <span className="text-xs text-muted-foreground">
                  {new Date(v.created_at).toLocaleString(locale)}
                </span>
                {v.note && <span className="text-sm text-muted-foreground">- {v.note}</span>}
                {!isActive && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="ms-auto"
                    data-testid={`version-activate-${v.version}`}
                    disabled={pending}
                    onClick={() => activate(v.version)}
                  >
                    {older ? t("history.rollback") : t("history.activate")}
                  </Button>
                )}
              </div>
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  {t("history.view")}
                </summary>
                <pre
                  dir="auto"
                  className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs"
                >
                  {v.body}
                </pre>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
