// Summaries for the load test: percentiles of response times and a check against limits.

export function percentile(sortedMs: number[], p: number): number {
  if (sortedMs.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedMs.length);
  return sortedMs[Math.min(sortedMs.length - 1, Math.max(0, rank - 1))];
}

export type Summary = { count: number; errors: number; errorRate: number; p50: number; p95: number; p99: number; max: number };

export function summarize(samples: { ms: number; ok: boolean }[]): Summary {
  const ok = samples.filter((s) => s.ok).map((s) => s.ms).sort((a, b) => a - b);
  const errors = samples.length - ok.length;
  return {
    count: samples.length,
    errors,
    errorRate: samples.length === 0 ? 0 : errors / samples.length,
    p50: percentile(ok, 50),
    p95: percentile(ok, 95),
    p99: percentile(ok, 99),
    max: ok.length ? ok[ok.length - 1] : 0,
  };
}

export type Limits = { maxErrorRate: number; maxP95Ms: number };

// What fails the run: any error above the allowed rate, or a 95th percentile that is too slow.
export function violations(name: string, s: Summary, l: Limits): string[] {
  const out: string[] = [];
  if (s.count === 0) out.push(`${name}: no requests were made`);
  if (s.errorRate > l.maxErrorRate) out.push(`${name}: ${s.errors} of ${s.count} requests failed (limit ${(l.maxErrorRate * 100).toFixed(1)}%)`);
  if (s.p95 > l.maxP95Ms) out.push(`${name}: p95 ${Math.round(s.p95)} ms is over ${l.maxP95Ms} ms`);
  return out;
}
