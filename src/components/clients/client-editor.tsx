"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { citableItems, ProfileFieldRow, type Sources } from "@/components/knowledge/profile-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { clientInputSchema } from "@/lib/clients/schema";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import { clearFactAction, saveClientInputsAction } from "@/lib/knowledge/actions";
import { type Draft, type FactChange, isChanged, projectCurrency, toChange, toDraft } from "@/lib/knowledge/drafts";
import { FIELDS, type FieldDef } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";

// What is saved for a field; when it moves (a save, a clear, a cited file deleted), an older
// unsaved edit no longer applies.
const signature = (fact: KnowledgeFact | undefined) =>
  fact ? `${fact.updatedAt}|${fact.source}|${JSON.stringify(fact.sourceRef)}` : "";

type Edit<T> = { value: T; base: string };

// The client page's inputs (name, website and every profile field) with one save button.
export function ClientEditor({
  clientId,
  initial,
  facts,
  sources,
  children,
}: {
  clientId: string;
  initial: { name: string; website: string | null };
  facts: KnowledgeFact[];
  sources: Sources;
  // Shown between the details and the profile.
  children?: React.ReactNode;
}) {
  const t = useTranslations("clients");
  const tk = useTranslations("knowledge.profile");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();

  const was = { name: initial.name, website: initial.website ?? "" };
  const detailsBase = `${was.name}|${was.website}`;
  const [detailsEdit, setDetailsEdit] = useState<Edit<typeof was> | null>(null);
  const details = detailsEdit?.base === detailsBase ? detailsEdit.value : was;
  const detailsChanged = details.name !== was.name || details.website !== was.website;

  const [edits, setEdits] = useState<Record<string, Edit<Draft>>>({});
  const [errors, setErrors] = useState<Record<string, ErrorCode>>({});
  const [saved, setSaved] = useState<string[]>([]);

  const currency = projectCurrency(facts);
  const rows = FIELDS.map((field) => {
    const fact = facts.find((x) => x.field === field.key);
    const edit = edits[field.key];
    const draft = edit?.base === signature(fact) ? edit.value : toDraft(field, fact, currency);
    return { field, fact, draft, changed: isChanged(field, fact, draft) };
  });
  const changes = rows.filter((r) => r.changed).length + (detailsChanged ? 1 : 0);
  const failed = Object.keys(errors).length > 0;

  function forget(key: string) {
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== key)));
    setSaved((s) => s.filter((k) => k !== key));
  }

  function editField(field: FieldDef, fact: KnowledgeFact | undefined, draft: Draft) {
    setEdits((e) => ({ ...e, [field.key]: { value: draft, base: signature(fact) } }));
    forget(field.key);
  }

  function editDetails(patch: Partial<typeof was>) {
    setDetailsEdit({ value: { ...details, ...patch }, base: detailsBase });
    forget("details");
  }

  function clear(key: string) {
    startTransition(async () => {
      const res = await clearFactAction(locale, clientId, key);
      if (!res.ok) {
        setErrors((e) => ({ ...e, [key]: res.error }));
        toast.error(te(res.error));
        return;
      }
      setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== key)));
      forget(key);
    });
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (changes === 0 || pending) return;
    // Every changed input is checked first: one that cannot be saved stops the whole save, so
    // nothing is written while something on screen still needs fixing.
    const problems: Record<string, ErrorCode> = {};
    if (detailsChanged && !clientInputSchema.safeParse(details).success) problems.details = "invalid_input";
    const toSave: FactChange[] = [];
    for (const r of rows) {
      if (!r.changed) continue;
      const citable = citableItems(r.draft.source, r.draft.ref, sources).map((i) => i.id);
      const change = toChange(r.field, r.draft, citable);
      if (change) toSave.push(change);
      else problems[r.field.key] = "invalid_input";
    }
    setErrors(problems);
    setSaved([]);
    if (Object.keys(problems).length > 0) {
      toast.error(t("fixFirst"));
      return;
    }
    startTransition(async () => {
      const res = await saveClientInputsAction(locale, clientId, {
        details: detailsChanged ? details : null,
        facts: toSave,
      });
      if (!res.ok) {
        toast.error(te(res.error));
        return;
      }
      setErrors(res.data.errors);
      setSaved(toSave.map((c) => c.field).filter((k) => !res.data.errors[k]));
      if (Object.keys(res.data.errors).length > 0) toast.error(t("savedPartly"));
      else toast.success(t("saved"));
    });
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-8" data-testid="client-editor" noValidate>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("editTitle")}</h2>
        <div className="flex max-w-lg flex-col gap-4" data-testid="client-form">
          <div className="flex flex-col gap-2">
            <Label htmlFor="clientName">{t("name")}</Label>
            <Input
              id="clientName"
              dir={textDirection(details.name)}
              value={details.name}
              onChange={(e) => editDetails({ name: e.target.value })}
              maxLength={160}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="clientWebsite">{t("website")}</Label>
            <Input
              id="clientWebsite"
              value={details.website}
              onChange={(e) => editDetails({ website: e.target.value })}
              dir="ltr"
              placeholder="https://"
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">{t("websiteHint")}</p>
          </div>
          {errors.details && (
            <p role="alert" data-testid="client-error" className="text-sm text-destructive">
              {te(errors.details)}
            </p>
          )}
        </div>
      </section>

      {children}

      <section id="client-profile" className="flex scroll-mt-6 flex-col gap-3">
        <h2 className="text-lg font-semibold">{tk("title")}</h2>
        <div className="flex max-w-2xl flex-col gap-6" data-testid="profile-form">
          {rows.map((r) => (
            <ProfileFieldRow
              key={r.field.key}
              field={r.field}
              fact={r.fact}
              draft={r.draft}
              sources={sources}
              error={errors[r.field.key]}
              saved={saved.includes(r.field.key) && !r.changed}
              pending={pending}
              onChange={(d) => editField(r.field, r.fact, d)}
              onClear={() => clear(r.field.key)}
            />
          ))}
        </div>
      </section>

      {/* Stays in reach while the inputs scroll past. */}
      <div className="sticky bottom-4 z-20 flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3 shadow-lift">
        <span className="text-sm text-muted-foreground" data-testid="client-save-status" aria-live="polite">
          {failed ? t("fixFirst") : changes === 0 ? t("noChanges") : t("unsaved", { count: changes })}
        </span>
        <Button type="submit" disabled={pending || changes === 0} data-testid="client-save">
          {pending ? t("saving") : t("saveAll")}
        </Button>
      </div>
    </form>
  );
}
