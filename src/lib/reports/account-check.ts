import { z } from "zod";
import type { MetaPlatform } from "@/lib/meta/oauth";

// What the account check found, saved with the run and shown in the report. Written by the worker, read
// by the website, so it lives here and not with either. The shared page gets a trimmed copy (the database
// builds it, rule 21: status, platform, handle, readAt, summary, the findings' text, the posting rate, the
// formats and the starting figures), so the step's internals have defaults: they are never needed to show the section.

// What the platform itself says about the account, copied by code and never by a model. Null: it did not
// give that number, which is not 0.
const FIGURE_KEYS = ["followers", "posts", "views", "viewers", "interactions"] as const;
const figureSchema = z.object({ key: z.enum(FIGURE_KEYS), value: z.number().nullable(), period: z.enum(["now", "days_28"]) });
export type AccountFigure = z.infer<typeof figureSchema>;

export const accountCheckSchema = z.object({
  status: z.enum(["checked", "skipped"]),
  reason: z.enum(["no_account", "expired", "not_configured", "budget", "failed"]).nullable().default(null),
  platform: z.enum(["instagram", "facebook"]),
  handle: z.string().nullable(),
  readAt: z.string(),
  summary: z.string().nullable(),
  findings: z.array(z.object({ text: z.string(), postIds: z.array(z.string()).default([]) })),
  // Null when the posts read did not cover the last 30 days: the rate is not known.
  postsPerWeek: z.number().nullable().default(null),
  formats: z.array(z.object({ format: z.string(), posts: z.number(), medianEngagement: z.number() })).default([]),
  // Empty in checks made before there were any.
  figures: z.array(figureSchema).default([]),
  missing: z.array(z.string()).default([]),
  dropped: z.number().default(0),
  tools: z.array(z.object({ name: z.string(), ok: z.boolean(), chars: z.number() })).default([]),
});

export type AccountCheck = Omit<z.infer<typeof accountCheckSchema>, "platform"> & { platform: MetaPlatform };

export function parseAccountCheck(data: unknown): AccountCheck | null {
  const r = accountCheckSchema.safeParse(data);
  return r.success ? r.data : null;
}

export function reportChecks(steps: { stepKey: string; status: string; data: unknown }[]): AccountCheck[] {
  void steps;
  return [];
}

export function sharedChecks(list: unknown): AccountCheck[] {
  void list;
  return [];
}
