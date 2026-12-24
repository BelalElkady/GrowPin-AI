import { z } from "zod";
import { calendarOptions } from "@/lib/reports/calendar-options";

// The specialist agents. Agency users cannot read the agent registry (prompts are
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
  "sales_planner",
  "sales_enablement",
  "partnerships",
] as const;

export const RUN_LANGUAGES = ["en", "ar"] as const;

export const startRunSchema = z
  .object({
    typeKey: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    language: z.enum(RUN_LANGUAGES),
    brief: z.string().trim().max(8000),
    requested: z.array(z.enum(SPECIALIST_KEYS)).max(20),
    // A content calendar's required answers.
    calendar: calendarOptions.optional(),
  })
  // A content calendar cannot start with a question unanswered, and nothing else takes answers.
  .refine((v) => (v.typeKey === "content_calendar") === !!v.calendar, { path: ["calendar"] });
export type StartRunInput = z.input<typeof startRunSchema>;

export const answersSchema = z.array(z.string().trim().min(1).max(2000)).min(1).max(20);
