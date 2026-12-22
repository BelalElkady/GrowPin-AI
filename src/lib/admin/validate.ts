import { z } from "zod";

export const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/;

export const agentSettingsSchema = z.object({
  model: z.string().max(100).regex(MODEL_PATTERN),
  maxTokens: z.number().int().min(256).max(32000),
  temperature: z.number().min(0).max(2),
  active: z.boolean(),
});
export type AgentSettings = z.infer<typeof agentSettingsSchema>;

export const promptSchema = z.object({
  body: z.string().refine((s) => s.trim().length > 0 && s.length <= 60000),
  note: z.string().max(500).nullable(),
  activate: z.boolean(),
});

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const count = (max: number) => z.number().int().min(1).max(max);

export const planSchema = z.object({
  key: z.string().regex(KEY),
  nameEn: z.string().trim().min(1).max(80),
  nameAr: z.string().trim().min(1).max(80),
  runs: count(1_000_000),
  clients: count(1_000_000),
  seats: count(1_000_000),
  concurrent: count(100),
  active: z.boolean(),
});
export type PlanInput = z.infer<typeof planSchema>;

const price = z.number().finite().min(0).max(1_000_000).nullable();
export const planPricesSchema = z.object({ key: z.string().regex(KEY), usd: price, egp: price });

export const planStorageSchema = z.object({ key: z.string().regex(KEY), gb: count(10_000) });

// An optional end date given as YYYY-MM-DD: the grant lasts through the end of that day (UTC).
export const grantSchema = z
  .object({
    agencyId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    planKey: z.string().regex(KEY),
    reason: z.string().trim().min(1).max(500),
    endsAt: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/)
      .optional(),
  })
  .transform((v, ctx) => {
    if (!v.endsAt) return { ...v, endsAt: null as string | null };
    const iso = `${v.endsAt}T23:59:59.000Z`;
    const t = Date.parse(iso);
    if (Number.isNaN(t) || t <= Date.now()) {
      ctx.addIssue({ code: "custom", message: "the end date must be in the future", path: ["endsAt"] });
      return z.NEVER;
    }
    return { ...v, endsAt: iso as string | null };
  });
export type GrantInput = z.input<typeof grantSchema>;

export function statsDays(v: string | string[] | undefined): 7 | 30 | 90 {
  const x = Array.isArray(v) ? v[0] : v;
  return x === "7" ? 7 : x === "90" ? 90 : 30;
}
