"use client";

import { useLocale, useTranslations } from "next-intl";
import { SourceSelect } from "@/components/knowledge/source-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import { type Draft, needsRef, toDraft } from "@/lib/knowledge/drafts";
import { FIELDS, type FieldDef, TARGET_MEASURES } from "@/lib/knowledge/fields";
import type { DataFileItem, DocumentItem, KnowledgeFact, SnapshotRef } from "@/lib/knowledge/queries";
import type { FactSource } from "@/lib/knowledge/sources";
import { COUNTRY_CODES } from "@/lib/knowledge/values";
import { hostnameOf, labelWithHost } from "@/lib/website/hostname";

const PERIODS = ["month", "quarter", "year", "total"] as const;

export type Sources = { documents: DocumentItem[]; dataFiles: DataFileItem[]; snapshots: SnapshotRef[] };

const selectClass =
  "h-8 w-full rounded-xl border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";
const textareaClass =
  "min-h-20 w-full rounded-xl border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

// What a draft of this source may cite. Parsed files of this client can be cited, and the one
// already cited stays listed. Website snapshots come latest first.
export function citableItems(source: FactSource, ref: string, sources: Sources): { id: string; name: string }[] {
  if (source === "from_website") return sources.snapshots.map((s) => ({ id: s.id, name: s.url }));
  const files = source === "from_document" ? sources.documents : source === "from_data_file" ? sources.dataFiles : [];
  return files.filter((i) => i.status === "parsed" || i.id === ref).map((i) => ({ id: i.id, name: i.fileName }));
}

function SourceLine({ fieldKey, fact, sources }: { fieldKey: string; fact: KnowledgeFact | undefined; sources: Sources }) {
  const t = useTranslations("knowledge");
  if (!fact) return null;
  const citedId = fact.sourceRef?.document_id ?? fact.sourceRef?.data_file_id ?? fact.sourceRef?.snapshot_id;
  const citedName =
    fact.source === "from_document"
      ? sources.documents.find((d) => d.id === citedId)?.fileName
      : fact.source === "from_data_file"
        ? sources.dataFiles.find((d) => d.id === citedId)?.fileName
        : fact.source === "from_website"
          ? hostnameOf(sources.snapshots.find((s) => s.id === citedId)?.url ?? "")
          : undefined;
  return (
    <p data-testid={`profile-label-${fieldKey}`} className="text-xs text-muted-foreground">
      {t(`sources.${fact.source}`)}
      {citedName && (
        <>
          {" · "}
          <bdi>{citedName}</bdi>
        </>
      )}
      {fact.contributorName && ` · ${fact.contributorName}`}
    </p>
  );
}

// One field as it is being edited. It holds nothing itself: the client editor keeps every draft
// and saves them together.
export function ProfileFieldRow({
  field,
  fact,
  draft,
  sources,
  error,
  saved = false,
  pending,
  guided = false,
  idPrefix = "profile",
  mark,
  onChange,
  onClear,
}: {
  field: FieldDef;
  fact: KnowledgeFact | undefined;
  draft: Draft;
  sources: Sources;
  /** Shown under the field, already in words when it is not an error code. */
  error: ErrorCode | { text: string } | undefined;
  saved?: boolean;
  pending: boolean;
  /** In the guided setup: no source to choose, and an optional field can be marked as not known yet. */
  guided?: boolean;
  /** Another start for the element ids, where the profile may be on the page as well. */
  idPrefix?: string;
  /** Where a suggested answer came from, shown beside the label. */
  mark?: string;
  onChange: (draft: Draft) => void;
  onClear?: () => void;
}) {
  const t = useTranslations("knowledge");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const key = field.key;
  const missing = draft.source === "missing";
  const countryName = new Intl.DisplayNames([locale], { type: "region" });

  const items = citableItems(draft.source, draft.ref, sources).map((i) => ({
    id: i.id,
    label: draft.source === "from_website" ? labelWithHost(t("sources.from_website"), i.name) : i.name,
  }));
  const fileSources: FactSource[] = [
    ...(sources.documents.some((d) => d.status === "parsed") ? (["from_document"] as const) : []),
    ...(sources.dataFiles.some((d) => d.status === "parsed") ? (["from_data_file"] as const) : []),
    ...(sources.snapshots.length > 0 ? (["from_website"] as const) : []),
  ];

  const edit = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });

  function changeSource(source: FactSource) {
    const first = citableItems(source, "", sources)[0]?.id;
    edit({ source, ref: source === draft.source ? draft.ref : (first ?? "") });
  }

  const id = `${idPrefix}-${key}`;
  let control: React.ReactNode;
  if (field.type === "longtext" || field.type === "list" || field.type === "links" || field.type === "products")
    control = (
      <textarea
        id={id}
        data-testid={`profile-field-${key}`}
        dir={textDirection(draft.text)}
        className={textareaClass}
        value={draft.text}
        disabled={missing}
        onChange={(e) => edit({ text: e.target.value })}
      />
    );
  else if (field.type === "select" || field.type === "country") {
    const options =
      field.type === "select"
        ? (field.options ?? []).map((o) => ({ value: o, label: t(`options.${key}.${o}`) }))
        : COUNTRY_CODES.map((c) => ({ value: c as string, label: countryName.of(c) ?? c }));
    control = (
      <select
        id={id}
        data-testid={`profile-field-${key}`}
        value={draft.text}
        disabled={missing}
        onChange={(e) => edit({ text: e.target.value })}
        className={selectClass}
      >
        <option value="" />
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (field.type === "target")
    control = (
      <div className="flex flex-wrap gap-2 sm:flex-nowrap">
        <select
          aria-label={t("profile.measure")}
          data-testid={`profile-measure-${key}`}
          value={draft.text}
          disabled={missing}
          onChange={(e) => edit({ text: e.target.value })}
          className={selectClass}
        >
          <option value="">{t("profile.measure")}</option>
          {TARGET_MEASURES.map((m) => (
            <option key={m} value={m}>
              {t(`options.target.${m}`)}
            </option>
          ))}
        </select>
        <Input
          id={id}
          data-testid={`profile-field-${key}`}
          type="number"
          min={0}
          dir="ltr"
          value={draft.amount}
          disabled={missing}
          onChange={(e) => edit({ amount: e.target.value })}
        />
        <select
          aria-label={t("profile.periodLabel")}
          data-testid={`profile-period-${key}`}
          value={draft.period}
          disabled={missing}
          onChange={(e) => edit({ period: e.target.value })}
          className={`${selectClass} w-36`}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t(`profile.period.${p}`)}
            </option>
          ))}
        </select>
      </div>
    );
  else if (field.type === "money")
    control = (
      <div className="flex gap-2">
        <Input
          id={id}
          data-testid={`profile-field-${key}`}
          type="number"
          min={0}
          dir="ltr"
          value={draft.amount}
          disabled={missing}
          onChange={(e) => edit({ amount: e.target.value })}
        />
        <Input
          aria-label={t("profile.currency")}
          data-testid={`profile-currency-${key}`}
          dir="ltr"
          maxLength={3}
          className="w-20 shrink-0"
          value={draft.currency}
          disabled={missing}
          onChange={(e) => edit({ currency: e.target.value })}
        />
        <select
          aria-label={t("profile.periodLabel")}
          data-testid={`profile-period-${key}`}
          value={draft.period}
          disabled={missing}
          onChange={(e) => edit({ period: e.target.value })}
          className={`${selectClass} w-36`}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t(`profile.period.${p}`)}
            </option>
          ))}
        </select>
      </div>
    );
  else
    control = (
      <Input
        id={id}
        data-testid={`profile-field-${key}`}
        dir={textDirection(draft.text)}
        value={draft.text}
        disabled={missing}
        onChange={(e) => edit({ text: e.target.value })}
      />
    );

  return (
    <div className="flex flex-col gap-2" data-testid={`profile-row-${key}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={id}>
          {t(`fields.${key}.label`)}
          {field.required && <span className="text-muted-foreground"> ({t("profile.required")})</span>}
        </Label>
        {mark && (
          <span data-testid={`profile-mark-${key}`} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
            {mark}
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t(`fields.${key}.hint`)}</p>
      {control}
      {guided && !field.required && (
        <label className="flex w-fit items-center gap-2 text-sm text-muted-foreground">
          <Checkbox
            checked={missing}
            onCheckedChange={(v) => edit({ source: v === true ? "missing" : "client_provided", ref: "" })}
            data-testid={`profile-skip-${key}`}
          />
          {t("profile.skip")}
        </label>
      )}
      {!guided && <div className="flex flex-wrap items-center gap-2">
        <div className="w-56">
          <Label htmlFor={`${id}-source`} className="sr-only">
            {t("profile.source")}
          </Label>
          <SourceSelect id={`${id}-source`} testId={`profile-source-${key}`} value={draft.source} extra={fileSources} onChange={changeSource} />
        </div>
        {needsRef(draft.source) && (
          <div className="w-56">
            <Label htmlFor={`${id}-ref`} className="sr-only">
              {t("profile.reference")}
            </Label>
            <select
              id={`${id}-ref`}
              data-testid={`profile-ref-${key}`}
              value={draft.ref}
              onChange={(e) => edit({ ref: e.target.value })}
              className={selectClass}
            >
              {items.length === 0 && <option value="">{t("profile.noReference")}</option>}
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {fact && onClear && (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onClear} data-testid={`profile-clear-${key}`}>
            {t("profile.clear")}
          </Button>
        )}
        {saved && (
          <span data-testid={`profile-saved-${key}`} className="text-sm text-muted-foreground">
            {t("profile.saved")}
          </span>
        )}
      </div>}
      {!guided && <SourceLine fieldKey={key} fact={fact} sources={sources} />}
      {error && (
        <p role="alert" data-testid={`profile-error-${key}`} className="text-sm text-destructive">
          {typeof error === "string" ? te(error) : error.text}
        </p>
      )}
    </div>
  );
}

// The profile for someone who may only read it.
export function ProfileView({ facts, sources }: { facts: KnowledgeFact[]; sources: Sources }) {
  const t = useTranslations("knowledge");
  const locale = useLocale() as Locale;
  const countryName = new Intl.DisplayNames([locale], { type: "region" });

  function value(field: FieldDef, fact: KnowledgeFact | undefined): string {
    const v = fact?.value;
    if (v === null || v === undefined) return "";
    if (field.type === "select") return t(`options.${field.key}.${String(v)}`);
    if (field.type === "country") return countryName.of(String(v)) ?? String(v);
    if (field.type === "money") {
      const m = v as { amount: number; currency: string; period: string };
      return `${m.amount} ${m.currency} / ${t(`profile.period.${m.period}`)}`;
    }
    if (field.type === "target") {
      const m = v as { measure: string; amount: number; period: string };
      return `${m.amount} ${t(`options.target.${m.measure}`)} / ${t(`profile.period.${m.period}`)}`;
    }
    const text = toDraft(field, fact).text;
    return field.type === "list" || field.type === "links" || field.type === "products" ? text.split("\n").join(", ") : text;
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6" data-testid="profile-form">
      {FIELDS.map((f) => {
        const fact = facts.find((x) => x.field === f.key);
        const text = value(f, fact);
        return (
          <div key={f.key} className="flex flex-col gap-1" data-testid={`profile-row-${f.key}`}>
            <span className="text-sm font-medium">{t(`fields.${f.key}.label`)}</span>
            <p data-testid={`profile-value-${f.key}`} className="align-page text-sm" dir={textDirection(text)}>
              {text || <span className="text-muted-foreground">{t("profile.empty")}</span>}
            </p>
            <SourceLine fieldKey={f.key} fact={fact} sources={sources} />
          </div>
        );
      })}
    </div>
  );
}
