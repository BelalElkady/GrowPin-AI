import { CheckCircle2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { SetupFinish } from "@/components/projects/setup/setup-nav";
import { Link } from "@/i18n/navigation";
import type { SPECIALIST_KEYS } from "@/lib/runs/validate";
import { setupHref, stepOfField, type SetupStep } from "@/lib/projects/setup";

// The last step: what still stops the project from starting, what the team will not know, and who
// is on the team.
export function SetupReview({
  agencyId,
  clientId,
  required,
  later,
  hasWebsite,
  hasFiles,
  team,
}: {
  agencyId: string;
  clientId: string;
  required: string[];
  later: string[];
  hasWebsite: boolean;
  hasFiles: boolean;
  team: string[] | null;
}) {
  const t = useTranslations("projects.setup");
  const tt = useTranslations("projects.team");
  const tk = useTranslations("knowledge.fields");
  const ta = useTranslations("runs.agents");
  const ready = required.length === 0 && team !== null;
  const item = (key: string, label: string, step: SetupStep) => (
    <li key={key} className="flex items-center justify-between gap-3 border-b py-2 last:border-b-0" data-testid={`review-item-${key}`}>
      <span>{label}</span>
      <Link href={setupHref(agencyId, clientId, step)} className="font-medium underline underline-offset-4">
        {t("review.edit")}
      </Link>
    </li>
  );
  const notYet = [
    ...later.map((k) => item(k, tk(`${k}.label`), stepOfField(k))),
    ...(hasWebsite ? [] : [item("website", t("review.website"), "sources")]),
    ...(hasFiles ? [] : [item("files", t("review.files"), "sources")]),
  ];
  return (
    <div className="flex flex-col gap-6">
      {ready ? (
        <p className="flex items-center gap-2 rounded-2xl border border-success/40 bg-success/10 p-4 font-medium" data-testid="review-ready">
          <CheckCircle2Icon aria-hidden className="size-5 shrink-0 text-success" />
          {t("review.ready")}
        </p>
      ) : (
        <section className="rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm" data-testid="review-required">
          <h3 className="font-semibold">{t("review.required")}</h3>
          <ul>
            {required.map((k) => item(k, tk(`${k}.label`), stepOfField(k)))}
            {team === null && item("team", t("step.team.title"), "team")}
          </ul>
        </section>
      )}
      {team && (
        <section className="flex flex-col gap-3 rounded-2xl border p-4" data-testid="review-team">
          <h3 className="font-semibold">{tt("title")}</h3>
          <ul className="flex flex-wrap gap-2 text-sm">
            {team.map((k) => (
              <li key={k} className="rounded-full bg-muted px-3 py-1">
                {ta(k as (typeof SPECIALIST_KEYS)[number])}
              </li>
            ))}
          </ul>
        </section>
      )}
      {notYet.length > 0 && (
        <section className="flex flex-col gap-1 rounded-2xl border p-4 text-sm" data-testid="review-later">
          <h3 className="font-semibold">{t("review.later")}</h3>
          <p className="text-muted-foreground">{t("review.laterHint")}</p>
          <ul>{notYet}</ul>
        </section>
      )}
      <SetupFinish agencyId={agencyId} clientId={clientId} ready={ready} />
    </div>
  );
}
