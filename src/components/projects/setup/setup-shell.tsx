import { CheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SETUP_STEPS, setupHref, type SetupStep, stepNumber } from "@/lib/projects/setup";
import { cn } from "@/lib/utils";

// The frame of every setup step: the title, the seven steps, and the step itself. A step that has
// been reached is a link; one ahead is not.
export function SetupShell({
  agencyId,
  project,
  step,
  furthest,
  children,
}: {
  agencyId: string;
  // Null for the first step of a project that does not exist yet.
  project: { id: string; name: string } | null;
  step: SetupStep;
  furthest: number;
  children: React.ReactNode;
}) {
  const t = useTranslations("projects.setup");
  const tc = useTranslations("clients");
  const at = stepNumber(step);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-8" data-testid="project-setup" data-step={step}>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">
          {project ? t.rich("title", { name: project.name, bdi: (c) => <bdi>{c}</bdi> }) : tc("newTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("newSubtitle")}</p>
      </header>

      <nav aria-label={t("stepsLabel")}>
        <p className="mb-3 text-sm font-medium sm:hidden">{t("progress", { step: at, total: SETUP_STEPS.length })}</p>
        <ol className="flex gap-1.5 sm:gap-2">
          {SETUP_STEPS.map((s) => {
            const n = stepNumber(s);
            const done = n < furthest;
            const current = s === step;
            const body = (
              <>
                <span aria-hidden className={cn("h-1.5 w-full rounded-full", current ? "bg-primary" : done ? "bg-primary/45" : "bg-muted")} />
                <span
                  className={cn(
                    "hidden items-center gap-1 text-xs font-medium sm:flex",
                    current ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {done && !current && <CheckIcon aria-hidden className="size-3 shrink-0" />}
                  {t(`step.${s}.title`)}
                </span>
              </>
            );
            const box = "flex flex-1 flex-col gap-2 rounded-md";
            return (
              <li key={s} className="flex flex-1" aria-current={current ? "step" : undefined} data-testid={`setup-step-${s}`} data-open={n <= furthest}>
                {project && n <= furthest && !current ? (
                  <Link href={setupHref(agencyId, project.id, s)} aria-label={t(`step.${s}.title`)} className={cn(box, "hover:opacity-80")}>
                    {body}
                  </Link>
                ) : (
                  <span className={box}>{body}</span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-bold">{t(`step.${step}.title`)}</h2>
        <p className="text-sm text-muted-foreground">{t(`step.${step}.intro`)}</p>
      </div>
      {children}
    </div>
  );
}
