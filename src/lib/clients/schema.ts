import { z } from "zod";

export const clientInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  website: z
    .string()
    .trim()
    .url()
    .regex(/^https?:\/\//i)
    .optional()
    .or(z.literal("")),
});

export type ClientInput = z.infer<typeof clientInputSchema>;

// An empty or missing website is stored as null.
export const websiteOrNull = (w: string | undefined): string | null =>
  w ? w : null;

// Only http(s) URLs may be rendered as links.
export const isHttpUrl = (w: string | null | undefined): w is string =>
  !!w && /^https?:\/\//i.test(w);
