// The profile inputs as the person is editing them, before one save writes the ones that changed.
import { CURRENCIES, type FieldDef } from "./fields";
import type { KnowledgeFact } from "./queries";
import type { FactSource } from "./sources";
import { validateFactValue } from "./values";

export type Draft = {
  text: string;
  amount: string;
  currency: string;
  period: string;
  source: FactSource;
  // Id of the cited document, data file or website read when the source needs one.
  ref: string;
};

export type FactChange = {
  field: string;
  value: unknown;
  source: FactSource;
  sourceRef: Record<string, string> | null;
};

type Money = { amount?: number; currency?: string; period?: string };
type Target = { measure?: string; amount?: number; period?: string };
type Product = { name?: string; price?: { amount: number; currency: string } };

const REF_KEY: Partial<Record<FactSource, string>> = {
  from_document: "document_id",
  from_data_file: "data_file_id",
  from_website: "snapshot_id",
};

export const needsRef = (source: FactSource) => REF_KEY[source] !== undefined;

// The currency the project works in, or the default when it has not been chosen yet.
export function projectCurrency(facts: { field: string; value: unknown }[]): string {
  const v = facts.find((f) => f.field === "currency")?.value;
  return typeof v === "string" && v ? v : CURRENCIES[0];
}

// Lists and links take one item per line; products one per line as "Name | 100 EGP". A target keeps
// what it measures in `text`.
export function toDraft(field: FieldDef, fact: KnowledgeFact | undefined, currency: string = CURRENCIES[0]): Draft {
  const d: Draft = {
    text: "",
    amount: "",
    currency,
    period: "month",
    source: fact?.source ?? "client_provided",
    ref: fact?.sourceRef?.document_id ?? fact?.sourceRef?.data_file_id ?? fact?.sourceRef?.snapshot_id ?? "",
  };
  const v = fact?.value;
  if (v === null || v === undefined) return d;
  if ((field.type === "list" || field.type === "links") && Array.isArray(v)) d.text = v.join("\n");
  else if (field.type === "products" && Array.isArray(v))
    d.text = (v as Product[])
      .map((p) => (p.price ? `${p.name} | ${p.price.amount} ${p.price.currency}` : p.name))
      .join("\n");
  else if (field.type === "money") {
    const m = v as Money;
    d.amount = String(m.amount ?? "");
    d.currency = m.currency ?? currency;
    d.period = m.period ?? "month";
  } else if (field.type === "target") {
    const m = v as Target;
    d.text = m.measure ?? "";
    d.amount = String(m.amount ?? "");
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
    case "links":
      // An address typed without its scheme is still an address.
      return lines(d.text).map((l) => (/^https?:\/\//i.test(l) ? l : `https://${l}`));
    case "products":
      return lines(d.text).map((l) => {
        const [name, price] = l.split("|").map((p) => p.trim());
        if (price === undefined) return { name };
        const m = /^(\d+(?:\.\d+)?)\s*([A-Za-z]{3})$/.exec(price);
        return m ? { name, price: { amount: Number(m[1]), currency: m[2].toUpperCase() } } : undefined;
      });
    case "money":
      return d.amount.trim() === ""
        ? undefined
        : { amount: Number(d.amount), currency: d.currency.trim().toUpperCase(), period: d.period };
    case "target":
      return d.amount.trim() === "" ? undefined : { measure: d.text, amount: Number(d.amount), period: d.period };
    default:
      return d.text;
  }
}

// Whether the person changed anything worth saving. A field that was never filled counts only once
// it holds something or is marked missing, so a stray source or currency pick saves nothing.
export function isChanged(field: FieldDef, fact: KnowledgeFact | undefined, d: Draft): boolean {
  if (!fact) return d.source === "missing" || d.text.trim() !== "" || d.amount.trim() !== "";
  const was = toDraft(field, fact);
  if (d.source !== was.source) return true;
  if (needsRef(d.source) && d.ref !== was.ref) return true;
  if (d.source === "missing") return false;
  if (field.type === "money") return d.amount !== was.amount || d.currency !== was.currency || d.period !== was.period;
  if (field.type === "target") return d.text !== was.text || d.amount !== was.amount || d.period !== was.period;
  return d.text !== was.text;
}

// What to write for a draft, or null when it cannot be saved as it stands.
export function toChange(field: FieldDef, d: Draft, citableIds: string[]): FactChange | null {
  const value = d.source === "missing" ? null : toValue(field, d);
  if (d.source !== "missing" && !validateFactValue(field, value).ok) return null;
  const refKey = REF_KEY[d.source];
  if (refKey && !citableIds.includes(d.ref)) return null;
  return { field: field.key, value, source: d.source, sourceRef: refKey ? { [refKey]: d.ref } : null };
}
