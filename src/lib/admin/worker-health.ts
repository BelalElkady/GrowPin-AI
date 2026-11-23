// How the platform owner reads the worker's heartbeat. It beats every 30 seconds, so a missed beat
// or two is normal, ten minutes of silence is not.
export type WorkerHealth = "ok" | "slow" | "down" | "unknown";

export function workerHealth(secondsSinceSeen: number | null): WorkerHealth {
  if (secondsSinceSeen == null) return "unknown";
  if (secondsSinceSeen <= 90) return "ok";
  if (secondsSinceSeen <= 600) return "slow";
  return "down";
}

// Queued work that has waited this long while the worker is up points to a stuck queue.
export const STUCK_QUEUE_SECONDS = 900;
