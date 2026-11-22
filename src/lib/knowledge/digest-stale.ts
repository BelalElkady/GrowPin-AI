// A digest still pending after this long was probably never picked up (no worker configured,
// a lost dispatch or a crashed job), so editors may request it again.
export const DIGEST_STALE_MS = 15 * 60 * 1000;

export function digestCanRetry(
  status: "pending" | "ok" | "failed" | null,
  updatedAt: string | null,
  now = Date.now(),
): boolean {
  if (status === null || status === "failed") return true;
  if (status === "pending" && updatedAt) return now - new Date(updatedAt).getTime() > DIGEST_STALE_MS;
  return false;
}
