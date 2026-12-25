import type { MetaAccess } from "@/lib/meta/env";
import { z } from "zod";
import type { MetaPlatform } from "@/lib/meta/oauth";
import { CHECK_PLATFORMS, CHECK_STEP, planCheckKey } from "@/lib/runs/checks";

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

// The finished checks of a run, in the order they are shown.
export function reportChecks(steps: { stepKey: string; status: string; data: unknown }[]): AccountCheck[] {
  return [CHECK_STEP, ...CHECK_PLATFORMS.map(planCheckKey)].flatMap((key) => {
    const step = steps.find((s) => s.stepKey === key && s.status === "completed");
    const check = step && parseAccountCheck(step.data);
    return check ? [check] : [];
  });
}

/** Whether to tell the agency that a plan found no account. Not when it could not connect one now. */
export function noneConnected(accounts: string[] | null | undefined, access: MetaAccess): boolean {
  return access === "open" && accounts?.length === 0;
}

/**
 * Whether the work rests on links to the client's social pages alone, which nobody opens: links were given,
 * no account was read, and the work has social content (a calendar that is not a blog, or a plan with Marketing).
 */
export function linksOnly(
  run: { socialLinks: boolean; isCalendar: boolean; channels: (string | undefined)[]; managers: string[] | undefined },
  checks: AccountCheck[],
): boolean {
  if (!run.socialLinks || checks.some((c) => c.status === "checked")) return false;
  return run.isCalendar ? run.channels.some((c) => c !== "blog") : !!run.managers?.includes("marketing");
}

// The checks a shared report carries. One that cannot be read is left out: the report still opens.
export function sharedChecks(list: unknown): AccountCheck[] {
  return Array.isArray(list) ? list.flatMap((c) => parseAccountCheck(c) ?? []) : [];
}
