// How full a limit is, from 0 (unused) to 1 (reached or over). A limit of 0 with anything used is full.
export function usageRatio(used: number, limit: number): number {
  if (used <= 0) return 0;
  if (limit <= 0) return 1;
  return Math.min(1, used / limit);
}

export type StorageState = "ok" | "near" | "full";

// From 80% on, the agency is told before an upload is refused.
export function storageState(used: number, limit: number): StorageState {
  const ratio = usageRatio(used, limit);
  return ratio >= 1 ? "full" : ratio >= 0.8 ? "near" : "ok";
}
