"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ProfileFieldRow } from "@/components/knowledge/profile-form";
import { SetupNav } from "@/components/projects/setup/setup-nav";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { type Draft, projectCurrency, toDraft } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";
import { saveSetupStepAction } from "@/lib/projects/actions";
import { nextStep, previousStep, setupHref, STEP_FIELDS, stepChanges, type SetupStep, type StepProblem } from "@/lib/projects/setup";

const NO_SOURCES = { documents: [], dataFiles: [], snapshots: [] };

// A step made of profile fields. Saving it opens the next one.
export function SetupFields({
  agencyId,
  clientId,
  step,
  facts,
  children,
}: {
  agencyId: string;
  clientId: string;
  step: SetupStep;
  facts: KnowledgeFact[];
  // Shown under the fields.
  children?: React.ReactNode;
}) {
  const t = useTranslations("projects.setup");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [edits, setEdits] = useState<Record<string, Draft>>({});
  const [problems, setProblems] = useState<Record<string, StepProblem>>({});
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<Record<string, ErrorCode>>({});

  // An amount not given yet follows the currency chosen on the same screen.
  const currency = edits.currency?.text || projectCurrency(facts);
  const rows = STEP_FIELDS[step].map((key) => {
    const fact = facts.find((f) => f.field === key);
    return { key, fact, draft: edits[key] ?? toDraft(fieldByKey(key)!, fact, currency) };
  });

  function edit(key: string, draft: Draft) {
    setEdits((e) => {
      const next = { ...e, [key]: draft };
      if (key === "currency" && next.budget && draft.text) next.budget = { ...next.budget, currency: draft.text };
      return next;
    });
    const without = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
    setProblems(without);
    setRefused(without);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { changes, problems: found } = stepChanges(rows);
    setProblems(found);
    setRefused({});
    setError(null);
    const first = rows.find((r) => found[r.key]);
    if (first) {
      setError(t("fixFirst"));
      document.getElementById(`profile-${first.key}`)?.focus();
      return;
    }
    startTransition(async () => {
      const res = await saveSetupStepAction(locale, clientId, step, { details: null, facts: changes });
      if (!res.ok) setError(te(res.error));
      else if (Object.keys(res.data.errors).length > 0) {
        setRefused(res.data.errors);
        setError(t("fixFirst"));
      } else router.push(setupHref(agencyId, clientId, nextStep(step)!));
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-8" noValidate>
      <div className="flex max-w-2xl flex-col gap-7">
        {rows.map((r) => {
          const problem = problems[r.key];
          return (
            <ProfileFieldRow
              key={r.key}
              guided
              field={fieldByKey(r.key)!}
              fact={r.fact}
              draft={r.draft}
              sources={NO_SOURCES}
              error={problem ? { text: t(problem === "required" ? "requiredField" : "invalidField") } : refused[r.key]}
              pending={pending}
              onChange={(d) => edit(r.key, d)}
            />
          );
        })}
      </div>
      {children}
      <SetupNav back={setupHref(agencyId, clientId, previousStep(step)!)} label={t("next")} pending={pending} error={error} />
    </form>
  );
}
