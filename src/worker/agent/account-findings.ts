import type { AccountCheck } from "@/lib/reports/account-check";
import type { PostSummary } from "@/worker/meta/reader";

// Code's checks on the account analyst's findings, and the figures code (not the model) works out.

const DAY = 86_400_000;
const WINDOW_DAYS = 30;
// Numbers up to this pass unseen: they are counts of posts or days ("3 of the last 5 posts").
const SMALL = 31;

// Numbers as digit strings: Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits
// read as 0-9, the Arabic decimal and percent signs as `.` and `%`, thousands separators (`,` or U+066C
// between a digit and a group of exactly three) are removed.
function normalise(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/٪/g, "%")
    .replace(/(?<=\d)[,٬](?=\d{3}(?!\d))/g, "");
}

// A figure is a number that touches a decimal mark, a percent sign or a K/M suffix ("4.7%", "2.4K").
// One match is a figure when it has any of those; otherwise it is a plain run of digits.
const NUMBER = /\d+(?:[.,]\d+)?(?:%|[KkMm](?![A-Za-z]))?/g;
const isFigure = (m: string) => /[.,%KkMm]/.test(m);
const stripZeros = (run: string) => run.replace(/^0+(?=\d)/, "");
const figureToken = (m: string) => stripZeros(m.replace(",", ".").replace(/[km]$/, (c) => c.toUpperCase()));

// Each maximal run of digits, without leading zeros. Strings, so a 17-digit post id is compared exactly.
export function digitRuns(text: string): string[] {
  return (normalise(text).match(/\d+/g) ?? []).map(stripZeros);
}

// The figures in a text, each as one token ("4.7", "15%", "2.4K").
export function figureRuns(text: string): string[] {
  return (normalise(text).match(NUMBER) ?? []).filter(isFigure).map(figureToken);
}

// What a tool result lets a finding say: its digit runs and its figures.
export function seenNumbers(text: string): string[] {
  return [...digitRuns(text), ...figureRuns(text)];
}

// A finding is dropped when it has a number above 31 (or longer than 2 digits) that no tool result held,
// or a figure (a decimal, a percentage, a K/M amount) that no tool result held: a figure is never small,
// and its pieces never stand for it.
export function checkFindings<F extends { text: string }>(findings: F[], seen: string[]): { kept: F[]; dropped: number } {
  const known = new Set(seen);
  const kept = findings.filter((f) => {
    const plain: string[] = [];
    for (const m of normalise(f.text).match(NUMBER) ?? []) {
      if (isFigure(m)) {
        if (!known.has(figureToken(m))) return false;
      } else plain.push(stripZeros(m));
    }
    return plain.every((run) => known.has(run) || (run.length <= 2 && Number(run) <= SMALL));
  });
  return { kept, dropped: findings.length - kept.length };
}

// Posts in the last 30 days per week, to 1 decimal place. Only known when the posts read cover the whole
// window: the oldest one is outside it, or the listing ended. Otherwise (5 posts read of a daily account)
// counting them would pass a guess off as the rate, so it is null.
export function postsPerWeek(posts: PostSummary[], now: Date, listEnded: boolean): number | null {
  if (posts.length === 0) return null;
  const from = now.getTime() - WINDOW_DAYS * DAY;
  const reachesBack = posts.some((p) => Date.parse(p.date) <= from);
  if (!reachesBack && !listEnded) return null;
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

// Formats with at least 2 posts of known engagement, by median likes + comments, highest first. A post
// whose likes or comments are unknown (hidden) is left out: a missing figure is never drawn as 0.
export function formatRanking(posts: PostSummary[]): AccountCheck["formats"] {
  const byFormat = new Map<string, number[]>();
  for (const p of posts) {
    if (p.likes === null || p.comments === null) continue;
    const list = byFormat.get(p.format) ?? [];
    list.push(p.likes + p.comments);
    byFormat.set(p.format, list);
  }
  return [...byFormat]
    .filter(([, e]) => e.length >= 2)
    .map(([format, e]) => ({ format, posts: e.length, medianEngagement: median(e) }))
    .sort((a, b) => b.medianEngagement - a.medianEngagement || a.format.localeCompare(b.format));
}
