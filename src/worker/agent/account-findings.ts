import type { AccountCheck } from "@/lib/reports/account-check";
import type { PostSummary } from "@/worker/meta/reader";

// Code's checks on the account analyst's findings, and the figures code (not the model) works out.

const DAY = 86_400_000;
const WINDOW_DAYS = 30;
// Numbers up to this pass unseen: they are counts of posts or days ("3 of the last 5 posts").
const SMALL = 31;

// Numbers as digit strings: Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits
// read as 0-9, thousands separators (`,` or U+066C between a digit and a group of exactly three) are
// removed, and each maximal run of digits comes back without leading zeros. Strings, so a 17-digit post
// id is compared exactly.
export function digitRuns(text: string): string[] {
  const ascii = text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/(?<=\d)[,٬](?=\d{3}(?!\d))/g, "");
  return (ascii.match(/\d+/g) ?? []).map((run) => run.replace(/^0+(?=\d)/, ""));
}

// A finding is dropped when it has a number above 31 (or longer than 2 digits) that no tool result held.
export function checkFindings<F extends { text: string }>(findings: F[], seen: string[]): { kept: F[]; dropped: number } {
  const known = new Set(seen);
  const kept = findings.filter((f) =>
    digitRuns(f.text).every((run) => known.has(run) || (run.length <= 2 && Number(run) <= SMALL)),
  );
  return { kept, dropped: findings.length - kept.length };
}

// Posts in the last 30 days per week, to 1 decimal place; null when the check read no posts.
export function postsPerWeek(posts: PostSummary[], now: Date): number | null {
  if (posts.length === 0) return null;
  const from = now.getTime() - WINDOW_DAYS * DAY;
  const recent = posts.filter((p) => {
    const t = Date.parse(p.date);
    return t > from && t <= now.getTime();
  }).length;
  return Math.round((recent / (WINDOW_DAYS / 7)) * 10) / 10;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Formats with at least 2 posts, by median likes + comments (unknown counts as 0), highest first.
export function formatRanking(posts: PostSummary[]): AccountCheck["formats"] {
  const byFormat = new Map<string, number[]>();
  for (const p of posts) {
    const list = byFormat.get(p.format) ?? [];
    list.push((p.likes ?? 0) + (p.comments ?? 0));
    byFormat.set(p.format, list);
  }
  return [...byFormat]
    .filter(([, e]) => e.length >= 2)
    .map(([format, e]) => ({ format, posts: e.length, medianEngagement: median(e) }))
    .sort((a, b) => b.medianEngagement - a.medianEngagement || a.format.localeCompare(b.format));
}
