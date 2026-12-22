import { z } from "zod";

// A phone with its country code as "+" and digits, or null when it cannot be read as one. Arabic
// and Persian digits, spacing and the "00" prefix are understood; a local number is refused, since
// nobody can message it from another country.
export function normalizePhone(raw: string): string | null {
  const compact = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    // Spacing, punctuation, and the invisible direction marks that come with copied numbers.
    .replace(/[\s().\-\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/^00/, "+");
  return /^\+[1-9][0-9]{7,14}$/.test(compact) ? compact : null;
}

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120),
  language: z.enum(["ar", "en"]),
  email: z
    .string()
    .trim()
    .max(254)
    .pipe(z.union([z.literal(""), z.email()]))
    .transform((v) => v || null),
  phone: z.string().transform((v, ctx) => {
    if (!v.trim()) return null;
    const phone = normalizePhone(v);
    if (phone) return phone;
    ctx.addIssue({ code: "custom", message: "phone" });
    return z.NEVER;
  }),
});

export type ContactInput = z.input<typeof contactSchema>;
export type ContactLanguage = z.infer<typeof contactSchema>["language"];
