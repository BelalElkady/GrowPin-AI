import { z } from "zod";

// The ten specialist agents. Agency users cannot read the agent registry (prompts are
// platform-admin only), so the start dialog names them from messages; the database checks
// that each requested one is an active specialist.
export const SPECIALIST_KEYS = [
  "strategy",
  "paid_media",
  "crm_automation",
  "commercial",
  "seo",
  "content_social",
  "b2b_sales",
  "analytics",
  "cro",
  "creative",
] as const;

export const RUN_LANGUAGES = ["en", "ar"] as const;

export const startRunSchema = z.object({
  typeKey: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  language: z.enum(RUN_LANGUAGES),
  brief: z.string().trim().max(8000),
  requested: z.array(z.enum(SPECIALIST_KEYS)).max(10),
});
export type StartRunInput = z.input<typeof startRunSchema>;

export const answersSchema = z.array(z.string().trim().min(1).max(2000)).min(1).max(20);
