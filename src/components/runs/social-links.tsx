"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ErrorCode } from "@/lib/errors";
import type { Draft } from "@/lib/knowledge/drafts";

export const SOCIAL_LINKS_ID = "run-social-links";

export type SocialLinksProps = {
  draft: Draft;
  /** Already in words when it is not an error code. */
  error: ErrorCode | { text: string } | undefined;
  pending: boolean;
  onChange: (draft: Draft) => void;
};

// The links to the client's social pages, given instead of a connected account. GrowPin never opens them,
// and says so here: links must not pass for an analysis of the account.
export function SocialLinks({ draft, error, pending, onChange }: SocialLinksProps) {
  const t = useTranslations("runs.accounts");
  const te = useTranslations("errors");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={SOCIAL_LINKS_ID}>{t("linksLabel")}</Label>
      <Textarea
        id={SOCIAL_LINKS_ID}
        data-testid="run-social-links"
        dir="ltr"
        className="min-h-16"
        value={draft.text}
        disabled={pending}
        aria-invalid={!!error}
        aria-describedby={`${SOCIAL_LINKS_ID}-hint`}
        // Typing an answer takes back an earlier "I don't have this".
        onChange={(e) => onChange({ ...draft, source: "client_provided", ref: "", text: e.target.value })}
      />
      <p id={`${SOCIAL_LINKS_ID}-hint`} className="text-xs text-muted-foreground">
        {t("linksHint")}
      </p>
      {error && (
        <p role="alert" className="text-destructive" data-testid="run-social-links-error">
          {typeof error === "string" ? te(error) : error.text}
        </p>
      )}
      <p className="rounded-xl bg-warning/12 p-3 text-xs text-warning ring-1 ring-warning/35 ring-inset" data-testid="run-social-warning">
        {t("linksWarning")}
      </p>
    </div>
  );
}
