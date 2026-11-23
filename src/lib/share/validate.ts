import { z } from "zod";

export const createShareSchema = z.object({
  version: z.number().int().min(1).max(10_000),
  appendices: z.boolean(),
  // A calendar day (YYYY-MM-DD); the link works until the end of that day, UTC. Empty: no expiry.
  expiresOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  override: z.boolean(),
});

export type CreateShareInput = z.infer<typeof createShareSchema>;

export function endOfDayUtc(day: string): string | null {
  const d = new Date(`${day}T23:59:59.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day ? null : d.toISOString();
}
