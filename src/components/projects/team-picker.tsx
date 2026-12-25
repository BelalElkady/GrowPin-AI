"use client";

import { CheckCircle2Icon, CrownIcon, UserRoundCogIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { SetupNav } from "@/components/projects/setup/setup-nav";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { saveSetupStepAction, saveTeamAction } from "@/lib/projects/actions";
import { nextStep, setupHref } from "@/lib/projects/setup";
import { missingAgents, TEAM_GROUPS, TEAM_LEAD } from "@/lib/projects/team";
import { DIRECTOR_KEY, isHandsOn, MANAGERS, managerKey } from "@/lib/runs/departments";
import type { SPECIALIST_KEYS } from "@/lib/runs/validate";
import { cn } from "@/lib/utils";

type Key = (typeof SPECIALIST_KEYS)[number];
export type TeamType = { key: string; nameEn: string; nameAr: string; coreAgents: string[] };

// The Commercial Director on top, a manager over each department (managers join a run by themselves, so
// they are not chosen), and what the chosen team can make. In the
// setup, saving it opens the review; on the project page it saves in place.
export function TeamPicker({
  agencyId,
  clientId,
  initial,
  active,
  types,
  canEdit,
  setup = false,
}: {
  agencyId: string;
  clientId: string;
  // Null is every agent.
  initial: string[] | null;
  active: string[];
  types: TeamType[];
  canEdit: boolean;
  setup?: boolean;
}) {
  const t = useTranslations("projects.team");
  const ts = useTranslations("projects.setup");
  const ta = useTranslations("runs.agents");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const choices = active.filter((k) => k !== TEAM_LEAD);
  const saved = (initial ?? (setup ? [] : choices)).filter((k) => choices.includes(k));
  const [team, setTeam] = useState<string[]>(saved);
  // A department nobody can work in yet is not shown. Some managers work without specialists.
  const departments = MANAGERS.filter((m) => isHandsOn(m) || TEAM_GROUPS[m].some((k) => active.includes(k)));
  const full = [TEAM_LEAD, ...team];
  const changed = team.length !== saved.length || team.some((k) => !saved.includes(k));
  const agent = (k: string) => ta(k as Key);
  const list = new Intl.ListFormat(locale, { type: "conjunction" });

  const toggle = (k: string, on: boolean) => setTeam((was) => (on ? [...was, k] : was.filter((x) => x !== k)));

  // In the setup a problem is shown beside the button.
  const problem = (text: string) => (setup ? setError(text) : toast.error(text));

  function save() {
    setError(null);
    if (team.length === 0) {
      problem(t("needOne"));
      return;
    }
    startTransition(async () => {
      const res = await saveTeamAction(locale, clientId, team);
      if (!res.ok) {
        problem(te(res.error));
        return;
      }
      if (!setup) {
        toast.success(t("saved"));
        return;
      }
      const step = await saveSetupStepAction(locale, clientId, "team", { details: null, facts: [] });
      if (step.ok) router.push(setupHref(agencyId, clientId, nextStep("team")!));
      else problem(te(step.error));
    });
  }

  const able = types.map((d) => ({ name: locale === "ar" ? d.nameAr : d.nameEn, key: d.key, missing: missingAgents(d, full, active) }));

  return (
    <div className="flex flex-col gap-6" data-testid="team-picker">
      <div className="mx-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border border-primary bg-primary/8 p-4" data-testid="team-lead">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <CrownIcon className="size-5" />
        </span>
        <span className="flex flex-col">
          <span className="font-semibold">{ta(DIRECTOR_KEY)}</span>
          <span className="text-xs text-muted-foreground">{t("lead")}</span>
          <span className="mt-1.5 text-xs" data-testid="team-consultant">
            <span className="font-semibold">{agent(TEAM_LEAD)}</span>
            <span className="text-muted-foreground">{` · ${t("consultant")}`}</span>
          </span>
        </span>
      </div>

      {canEdit && team.length < choices.length && (
        <Button type="button" variant="outline" size="sm" className="self-center" onClick={() => setTeam(choices)} data-testid="team-select-all">
          {t("selectAll")}
        </Button>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {departments.map((g) => (
          <fieldset key={g} className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{t(`groups.${g}`)}</legend>
            <div className="flex items-center gap-3 rounded-2xl border border-dashed p-3" data-testid={`team-manager-${g}`}>
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/12 text-foreground dark:text-primary">
                <UserRoundCogIcon className="size-4" />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold">{ta(managerKey(g))}</span>
                <span className="text-xs text-muted-foreground">{t(`managerAbout.${g}`)}</span>
                <span className="text-xs text-muted-foreground">{t("manager")}</span>
              </span>
            </div>
            {(TEAM_GROUPS[g] as readonly Key[])
              .filter((k) => active.includes(k))
              .map((k) => {
                const on = team.includes(k);
                return (
                  <label
                    key={k}
                    className={cn(
                      "flex items-start gap-3 rounded-2xl border bg-card p-3 transition-colors",
                      on && "border-primary bg-primary/8",
                      canEdit ? "cursor-pointer hover:border-foreground/25" : !on && "opacity-50",
                    )}
                  >
                    <Checkbox
                      checked={on}
                      disabled={!canEdit}
                      onCheckedChange={(v) => toggle(k, v === true)}
                      data-testid={`team-agent-${k}`}
                      className="mt-0.5"
                    />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold">{agent(k)}</span>
                      <span className="text-xs text-muted-foreground">{t(`about.${k}`)}</span>
                    </span>
                  </label>
                );
              })}
          </fieldset>
        ))}
      </div>

      {team.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl border p-4 text-sm" data-testid="team-can-make" aria-live="polite">
          <h3 className="font-semibold">{t("canMake")}</h3>
          <ul className="flex flex-col gap-1.5">
            {able.map((d) => (
              <li key={d.key} data-testid={`team-type-${d.key}`} data-able={d.missing.length === 0} className={cn(d.missing.length > 0 && "text-muted-foreground")}>
                {d.missing.length === 0 ? (
                  <span className="flex items-center gap-2">
                    <CheckCircle2Icon aria-hidden className="size-4 shrink-0 text-success" />
                    {d.name}
                  </span>
                ) : (
                  <span className="block ps-6">{t("cannotMake", { type: d.name, agents: list.format(d.missing.map(agent)) })}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canEdit &&
        (setup ? (
          <SetupNav back={setupHref(agencyId, clientId, "accounts")} label={ts("next")} pending={pending} error={error} onNext={save} />
        ) : (
          <div>
            <Button type="button" onClick={save} disabled={pending || !changed || team.length === 0} data-testid="team-save">
              {t("save")}
            </Button>
          </div>
        ))}
    </div>
  );
}
