// The Business step's answers as an AI agent suggests them from a website: what it may return, what
// is kept of it, and how the answers start a person's draft.
import { z } from "zod";
import type { Draft } from "@/lib/knowledge/drafts";
import { toDraft } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import { validateFactValue } from "@/lib/knowledge/values";

export const ANSWER_FIELDS = [
  "company", "industry", "sub_industry", "business_model", "products", "ideal_customers", "competitors", "sales_cycle", "sales_process",
] as const;
export type AnswerField = (typeof ANSWER_FIELDS)[number];
/** Values that passed the profile's own checks; a field the website does not answer is absent. */
export type WebsiteAnswers = Partial<Record<AnswerField, unknown>>;

// Worked out from what the website offers rather than read on it, so they are kept as assumptions.
const WORKED_OUT: readonly string[] = ["business_model", "ideal_customers"];

export const websiteOutput = z.object({
  company: z.string().nullable(),
  industry: z.string().nullable(),
  sub_industry: z.string().nullable(),
  business_model: z.enum(["b2b", "b2c", "d2c", "marketplace", "hybrid"]).nullable(),
  products: z.array(z.object({ name: z.string(), price: z.object({ amount: z.number(), currency: z.string() }).nullable() })),
  ideal_customers: z.string().nullable(),
  competitors: z.array(z.string()),
  sales_cycle: z.string().nullable(),
  sales_process: z.string().nullable(),
});

const LIST_MAX = 50;

// Arabic digits become Latin ones, and separators inside a number go: "٢٬٥٠٠" and "2,500" read "2500".
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".")
    .replace(/(\d)[,٬،](?=\d{3}(?!\d))/g, "$1")
    .replace(/(\.\d*?)0+(?!\d)/g, "$1")
    .replace(/\.(?!\d)/g, " ")
    .replace(/\s+/g, " ");

// Keeps what can be saved as it is. A price or a competitor that is not in the website's own text
// was made up, so it is dropped.
export function keepAnswers(raw: unknown, siteText: string): WebsiteAnswers {
  const parsed = websiteOutput.safeParse(raw);
  if (!parsed.success) return {};
  const a = parsed.data;
  const site = plain(siteText);
  const shown = (n: number) => new RegExp(`(?<![\\d.])${String(n).replace(".", "\\.")}(?![\\d]|\\.\\d)`).test(site);
  const values: Record<AnswerField, unknown> = {
    ...a,
    products: a.products
      .filter((p) => p.name.trim())
      .slice(0, LIST_MAX)
      // "|" separates a name from its price where products are typed.
      .map(({ name, price }) => ({
        name: name.replaceAll("|", "/"),
        ...(price && shown(price.amount) && /^[a-z]{3}$/i.test(price.currency.trim())
          ? { price: { amount: price.amount, currency: price.currency.trim().toUpperCase() } }
          : {}),
      })),
    competitors: a.competitors.filter((c) => c.trim() && site.includes(plain(c).trim())).slice(0, LIST_MAX),
  };
  return onlyValid(values);
}

// Stored answers are read back through the same checks.
export function onlyValid(raw: unknown): WebsiteAnswers {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: WebsiteAnswers = {};
  for (const key of ANSWER_FIELDS) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === null || v === undefined || (Array.isArray(v) && v.length === 0)) continue;
    const checked = validateFactValue(fieldByKey(key)!, v);
    if (checked.ok) out[key] = checked.value;
  }
  return out;
}

// What a field the person has not answered starts with, or null when the website does not say.
export function answerDraft(key: string, answers: WebsiteAnswers, snapshotId: string): Draft | null {
  const value = answers[key as AnswerField];
  if (value === undefined) return null;
  const guess = WORKED_OUT.includes(key);
  return toDraft(fieldByKey(key)!, {
    field: key,
    value,
    source: guess ? "assumption" : "from_website",
    sourceRef: guess ? null : { snapshot_id: snapshotId },
    updatedAt: "",
    contributorName: "",
  });
}
