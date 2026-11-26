"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { SourceSelect } from "@/components/knowledge/source-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { clearFactAction, setFactAction } from "@/lib/knowledge/actions";
import { FIELDS, type FieldDef } from "@/lib/knowledge/fields";
import type {
  DataFileItem,
  DocumentItem,
  KnowledgeFact,
  SnapshotRef,
} from "@/lib/knowledge/queries";
import type { FactSource } from "@/lib/knowledge/sources";
import { hostnameOf, labelWithHost } from "@/lib/website/hostname";
import { COUNTRY_CODES, validateFactValue } from "@/lib/knowledge/values";

const PERIODS = ["month", "quarter", "year", "total"] as const;

type Draft = {
  text: string;
  amount: string;
  currency: string;
  period: string;
  source: FactSource;
  // Id of the cited document or data file when the source is a file source.
  ref: string;
};

type Money = { amount?: number; currency?: string; period?: string };
type Product = { name?: string; price?: { amount: number; currency: string } };

// Lists take one item per line; products one per line as "Name | 100 EGP".
function toDraft(field: FieldDef, fact: KnowledgeFact | undefined): Draft {
  const d: Draft = {
    text: "",
    amount: "",
    currency: "EGP",
    period: "month",
    source: fact?.source ?? "client_provided",
    ref:
      fact?.sourceRef?.document_id ??
      fact?.sourceRef?.data_file_id ??
      fact?.sourceRef?.snapshot_id ??
      "",
  };
  const v = fact?.value;
  if (v === null || v === undefined) return d;
  if (field.type === "list" && Array.isArray(v)) d.text = v.join("\n");
  else if (field.type === "products" && Array.isArray(v))
    d.text = (v as Product[])
      .map((p) =>
        p.price ? `${p.name} | ${p.price.amount} ${p.price.currency}` : p.name,
      )
      .join("\n");
  else if (field.type === "money") {
    const m = v as Money;
    d.amount = String(m.amount ?? "");
    d.currency = m.currency ?? "EGP";
    d.period = m.period ?? "month";
  } else if (typeof v === "string") d.text = v;
  return d;
}

const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

// Returns undefined parts when the draft cannot form a value; validation then fails.
function toValue(field: FieldDef, d: Draft): unknown {
  switch (field.type) {
    case "list":
      return lines(d.text);
    case "products":
      return lines(d.text).map((l) => {
        const [name, price] = l.split("|").map((p) => p.trim());
        if (price === undefined) return { name };
        const m = /^(\d+(?:\.\d+)?)\s*([A-Za-z]{3})$/.exec(price);
        return m
          ? {
              name,
              price: { amount: Number(m[1]), currency: m[2].toUpperCase() },
            }
          : undefined;
      });
    case "money":
      return d.amount.trim() === ""
        ? undefined
        : {
            amount: Number(d.amount),
            currency: d.currency.trim().toUpperCase(),
            period: d.period,
          };
    default:
      return d.text;
  }
}

const selectClass =
  "h-8 w-full rounded-xl border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";
const textareaClass =
  "min-h-20 w-full rounded-xl border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

function FieldRow({
  clientId,
  field,
  fact,
  canEdit,
  documents,
  dataFiles,
  snapshots,
}: {
  clientId: string;
  field: FieldDef;
  fact: KnowledgeFact | undefined;
  canEdit: boolean;
  documents: DocumentItem[];
  dataFiles: DataFileItem[];
  snapshots: SnapshotRef[];
}) {
  const t = useTranslations("knowledge");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [draft, setDraft] = useState<Draft>(() => toDraft(field, fact));
  // The saved fact changed (a save, a clear, or a cited file deleted): start over from it.
  const signature = fact
    ? `${fact.updatedAt}|${fact.source}|${JSON.stringify(fact.sourceRef)}`
    : "";
  const [seen, setSeen] = useState(signature);
  if (signature !== seen) {
    setSeen(signature);
    setDraft(toDraft(field, fact));
  }
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const key = field.key;
  const missing = draft.source === "missing";
  const countryName = new Intl.DisplayNames([locale], { type: "region" });

  // Parsed files of this client can be cited; the one already cited stays listed.
  // Website snapshots come latest first and are labelled by host only.
  const items: { id: string; label: string }[] =
    draft.source === "from_website"
      ? snapshots.map((s) => ({
          id: s.id,
          label: labelWithHost(t("sources.from_website"), s.url),
        }))
      : (draft.source === "from_document"
          ? documents
          : draft.source === "from_data_file"
            ? dataFiles
            : []
        )
          .filter((i) => i.status === "parsed" || i.id === draft.ref)
          .map((i) => ({ id: i.id, label: i.fileName }));
  const fileSources: FactSource[] = [
    ...(documents.some((d) => d.status === "parsed")
      ? (["from_document"] as const)
      : []),
    ...(dataFiles.some((d) => d.status === "parsed")
      ? (["from_data_file"] as const)
      : []),
    ...(snapshots.length > 0 ? (["from_website"] as const) : []),
  ];
  const isFileSource =
    draft.source === "from_document" ||
    draft.source === "from_data_file" ||
    draft.source === "from_website";

  function changeSource(source: FactSource) {
    const first =
      source === "from_website"
        ? snapshots[0]?.id
        : (source === "from_document"
            ? documents
            : source === "from_data_file"
              ? dataFiles
              : []
          ).find((i) => i.status === "parsed")?.id;
    const ref = source === draft.source ? draft.ref : (first ?? "");
    edit({ source, ref });
  }

  function edit(patch: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setSaved(false);
    setError(null);
  }

  function fail(code: ErrorCode) {
    setError(code);
    toast.error(te(code));
  }

  function save() {
    const value = missing ? null : toValue(field, draft);
    if (!missing && !validateFactValue(field, value).ok) {
      setError("invalid_input");
      return;
    }
    if (isFileSource && !items.some((i) => i.id === draft.ref)) {
      setError("invalid_input");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await setFactAction(
        locale,
        clientId,
        key,
        value,
        draft.source,
        draft.source === "from_document"
          ? { document_id: draft.ref }
          : draft.source === "from_data_file"
            ? { data_file_id: draft.ref }
            : draft.source === "from_website"
              ? { snapshot_id: draft.ref }
              : null,
      );
      if (res.ok) setSaved(true);
      else fail(res.error);
    });
  }

  function clear() {
    startTransition(async () => {
      const res = await clearFactAction(locale, clientId, key);
      if (res.ok) {
        setDraft(toDraft(field, undefined));
        setSaved(false);
      } else fail(res.error);
    });
  }

  function readOnlyValue(): string {
    const v = fact?.value;
    if (v === null || v === undefined) return "";
    if (field.type === "select") return t(`options.${key}.${String(v)}`);
    if (field.type === "country") return countryName.of(String(v)) ?? String(v);
    if (field.type === "money") {
      const m = v as Money;
      return `${m.amount} ${m.currency} / ${t(`profile.period.${m.period}`)}`;
    }
    const d = toDraft(field, fact);
    return field.type === "list" || field.type === "products"
      ? d.text.split("\n").join(", ")
      : d.text;
  }

  const id = `profile-${key}`;
  let control: React.ReactNode;
  if (
    field.type === "longtext" ||
    field.type === "list" ||
    field.type === "products"
  )
    control = (
      <textarea
        id={id}
        data-testid={`profile-field-${key}`}
        className={textareaClass}
        value={draft.text}
        disabled={missing}
        onChange={(e) => edit({ text: e.target.value })}
      />
    );
  else if (field.type === "select" || field.type === "country") {
    const options =
      field.type === "select"
        ? (field.options ?? []).map((o) => ({
            value: o,
            label: t(`options.${key}.${o}`),
          }))
        : COUNTRY_CODES.map((c) => ({
            value: c as string,
            label: countryName.of(c) ?? c,
          }));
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
  } else if (field.type === "money")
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
          className="w-24"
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
        value={draft.text}
        disabled={missing}
        onChange={(e) => edit({ text: e.target.value })}
      />
    );

  const citedId =
    fact?.sourceRef?.document_id ??
    fact?.sourceRef?.data_file_id ??
    fact?.sourceRef?.snapshot_id;
  const citedName =
    fact?.source === "from_document"
      ? documents.find((d) => d.id === citedId)?.fileName
      : fact?.source === "from_data_file"
        ? dataFiles.find((d) => d.id === citedId)?.fileName
        : fact?.source === "from_website"
          ? hostnameOf(snapshots.find((s) => s.id === citedId)?.url ?? "")
          : undefined;

  const sourceLine = fact && (
    <p
      data-testid={`profile-label-${key}`}
      className="text-xs text-muted-foreground"
    >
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

  if (!canEdit)
    return (
      <div className="flex flex-col gap-1" data-testid={`profile-row-${key}`}>
        <span className="text-sm font-medium">{t(`fields.${key}.label`)}</span>
        <p data-testid={`profile-value-${key}`} className="text-sm">
          {readOnlyValue() || (
            <span className="text-muted-foreground">{t("profile.empty")}</span>
          )}
        </p>
        {sourceLine}
      </div>
    );

  return (
    <div className="flex flex-col gap-2" data-testid={`profile-row-${key}`}>
      <Label htmlFor={id}>
        {t(`fields.${key}.label`)}
        {field.required && (
          <span className="text-muted-foreground">
            {" "}
            ({t("profile.required")})
          </span>
        )}
      </Label>
      <p className="text-xs text-muted-foreground">{t(`fields.${key}.hint`)}</p>
      {control}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-56">
          <Label htmlFor={`${id}-source`} className="sr-only">
            {t("profile.source")}
          </Label>
          <SourceSelect
            id={`${id}-source`}
            testId={`profile-source-${key}`}
            value={draft.source}
            extra={fileSources}
            onChange={changeSource}
          />
        </div>
        {isFileSource && (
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
              {items.length === 0 && (
                <option value="">{t("profile.noReference")}</option>
              )}
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={save}
          data-testid={`profile-save-${key}`}
        >
          {t("profile.save")}
        </Button>
        {fact && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={clear}
            data-testid={`profile-clear-${key}`}
          >
            {t("profile.clear")}
          </Button>
        )}
        {saved && (
          <span
            data-testid={`profile-saved-${key}`}
            className="text-sm text-muted-foreground"
          >
            {t("profile.saved")}
          </span>
        )}
      </div>
      {sourceLine}
      {error && (
        <p
          role="alert"
          data-testid={`profile-error-${key}`}
          className="text-sm text-destructive"
        >
          {te(error)}
        </p>
      )}
    </div>
  );
}

export function ProfileForm({
  clientId,
  facts,
  canEdit,
  documents,
  dataFiles,
  snapshots,
}: {
  clientId: string;
  facts: KnowledgeFact[];
  canEdit: boolean;
  documents: DocumentItem[];
  dataFiles: DataFileItem[];
  snapshots: SnapshotRef[];
}) {
  return (
    <div className="flex max-w-2xl flex-col gap-6" data-testid="profile-form">
      {FIELDS.map((f) => (
        <FieldRow
          key={f.key}
          clientId={clientId}
          field={f}
          fact={facts.find((x) => x.field === f.key)}
          canEdit={canEdit}
          documents={documents}
          dataFiles={dataFiles}
          snapshots={snapshots}
        />
      ))}
    </div>
  );
}
