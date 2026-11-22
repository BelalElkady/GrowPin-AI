// One read per client every 30 seconds, measured from the client's latest snapshot, so the limit
// needs no table of its own and holds across server instances.
export const READ_COOLDOWN_MS = 30_000;

// Milliseconds still to wait (0 when a read is allowed). `now` is injected for tests.
export function cooldownRemaining(
  latestFetchedAt: string | null,
  now: number,
  windowMs: number = READ_COOLDOWN_MS,
): number {
  if (!latestFetchedAt) return 0;
  const at = new Date(latestFetchedAt).getTime();
  if (!Number.isFinite(at)) return 0;
  // A timestamp in the future (clock skew) counts as "just now", never as a longer wait.
  const elapsed = Math.max(0, now - at);
  return Math.max(0, windowMs - elapsed);
}
