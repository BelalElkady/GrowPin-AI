import { CheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { clientTabHref } from "@/lib/clients/tabs";
import { cn } from "@/lib/utils";

type Step = { key: "added" | "facts" | "source" | "run"; done: boolean; href?: string; hint: string };

// The four steps that make a new client ready for good work, in order: added, required facts in,
// at least one source the team can cite, and a first deliverable. Each open step links to where it
// is done. Once every step is done the strip goes away.
export function ClientSetup({
  agencyId,
  clientId,
  missingFacts,
  hasSource,
  runCount,
}: {
  agencyId: string;
  clientId: string;
  missingFacts: number;
  hasSource: boolean;
  runCount: number;
}) {
  const t = useTranslations("clients.setup");
  const steps: Step[] = [
    { key: "added", done: true, hint: t("added.hint") },
    {
      key: "facts",
      done: missingFacts === 0,
      href: clientTabHref(agencyId, clientId, "profile", "client-profile"),
      hint: missingFacts === 0 ? t("facts.done") : t("facts.hint", { missing: missingFacts }),
    },
    { key: "source", done: hasSource, href: clientTabHref(agencyId, clientId, "profile", "client-website"), hint: t("source.hint") },
    { key: "run", done: runCount > 0, hint: t("run.hint") },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  // The first open step is the one to do now.
  const current = steps.findIndex((s) => !s.done);

  return (
    <section
      className="flex flex-col gap-5 rounded-3xl border bg-card p-5 shadow-card sm:p-6"
      data-testid="client-setup"
      aria-labelledby="client-setup-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="client-setup-title" className="text-lg font-bold">
          {t("title")}
        </h2>
        <span className="text-sm tabular-nums text-muted-foreground" data-testid="client-setup-progress">
          {t("progress", { done, total: steps.length })}
        </span>
      </div>
      <ol className="grid gap-4 md:grid-cols-4 md:gap-3">
        {steps.map((s, i) => {
          const body = (
            <>
              <span
                aria-hidden
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums",
                  s.done
                    ? "bg-primary text-primary-foreground"
                    : i === current
                      ? "border-2 border-primary text-foreground"
                      : "border-2 border-dashed border-border text-muted-foreground",
                )}
              >
                {s.done ? <CheckIcon className="size-4" /> : i + 1}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn("text-sm font-semibold", s.done && "text-muted-foreground")}>
                  {t(`${s.key}.title`)}
                </span>
                <span className="text-xs leading-snug text-muted-foreground">{s.hint}</span>
              </span>
            </>
          );
          return (
            <li
              key={s.key}
              data-testid={`client-setup-${s.key}`}
              data-done={s.done}
              aria-current={i === current ? "step" : undefined}
              className="relative md:after:absolute md:after:top-4 md:after:start-11 md:after:end-0 md:after:border-t-2 md:after:border-dashed md:after:border-border md:last:after:hidden data-[done=true]:md:after:border-solid data-[done=true]:md:after:border-primary/60"
            >
              {s.href && !s.done ? (
                <Link
                  href={s.href}
                  className="-m-1 flex items-start gap-3 rounded-xl p-1 transition-colors hover:bg-muted/60 md:flex-col md:gap-2"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex items-start gap-3 md:flex-col md:gap-2">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
