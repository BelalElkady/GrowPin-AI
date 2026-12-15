import { z } from "zod";
import type { MetaPlatform } from "@/lib/meta/oauth";

// What the account check found, saved with the run and shown in the report. Written by the worker, read
// by the website, so it lives here and not with either.
export const accountCheckSchema = z.object({
  status: z.enum(["checked", "skipped"]),
  reason: z.enum(["no_account", "expired", "not_configured", "budget", "failed"]).nullable(),
  platform: z.enum(["instagram", "facebook"]),
  handle: z.string().nullable(),
  readAt: z.string(),
  summary: z.string().nullable(),
  findings: z.array(z.object({ text: z.string(), postIds: z.array(z.string()) })),
  postsPerWeek: z.number().nullable(),
  formats: z.array(z.object({ format: z.string(), posts: z.number(), medianEngagement: z.number() })),
  missing: z.array(z.string()),
  dropped: z.number(),
  tools: z.array(z.object({ name: z.string(), ok: z.boolean(), chars: z.number() })),
});

export type AccountCheck = Omit<z.infer<typeof accountCheckSchema>, "platform"> & { platform: MetaPlatform };

export function parseAccountCheck(data: unknown): AccountCheck | null {
  const r = accountCheckSchema.safeParse(data);
  return r.success ? r.data : null;
}
