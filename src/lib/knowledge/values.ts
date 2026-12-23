import { z } from "zod";
import { type FieldDef, TARGET_MEASURES } from "./fields";

// Same list the agency country pickers offer (ISO-3166 alpha-2).
export const COUNTRY_CODES = ["EG", "SA", "AE", "KW", "QA", "BH", "OM", "JO", "US", "GB"] as const;

const currency = z.string().regex(/^[A-Z]{3}$/);
const text = (max: number) => z.string().trim().min(1).max(max);

const product = z.object({
  name: z.string().trim().min(1).max(200),
  price: z.object({ amount: z.number().min(0), currency }).optional(),
});

const money = z.object({
  amount: z.number().min(0),
  currency,
  period: z.enum(["month", "quarter", "year", "total"]),
});

const target = z.object({
  measure: z.enum(TARGET_MEASURES),
  amount: z.number().positive(),
  period: z.enum(["month", "quarter", "year", "total"]),
});

const link = z.string().trim().max(500).regex(/^https?:\/\//i).pipe(z.url());

function schemaFor(field: FieldDef): z.ZodType {
  switch (field.type) {
    case "text":
      return text(200);
    case "longtext":
      return text(4000);
    case "select":
      return z.enum(field.options as [string, ...string[]]);
    case "list":
      return z.array(z.string().trim().min(1).max(200)).max(50);
    case "products":
      return z.array(product).max(50);
    case "money":
      return money;
    case "target":
      return target;
    case "links":
      return z.array(link).min(1).max(20);
    case "country":
      return z.enum(COUNTRY_CODES);
  }
}

export function validateFactValue(
  field: FieldDef,
  value: unknown,
): { ok: true; value: unknown } | { ok: false } {
  const parsed = schemaFor(field).safeParse(value);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}
