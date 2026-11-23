// How full a limit is, from 0 (unused) to 1 (reached or over). A limit of 0 with anything used is full.
export function usageRatio(used: number, limit: number): number {
  if (used <= 0) return 0;
  if (limit <= 0) return 1;
  return Math.min(1, used / limit);
}
