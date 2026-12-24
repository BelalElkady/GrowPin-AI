import type { MetaPlatform } from "@/lib/meta/oauth";
import type { AccountFigure } from "@/lib/reports/account-check";

// The starting figures of a connected account, copied from the platform's own answers: no model has a
// hand in them. The two platforms name the same thing differently.
type Totals = Record<string, number | null>;
const TOTALS: Record<MetaPlatform, { key: AccountFigure["key"]; metric: string }[]> = {
  instagram: [
    { key: "views", metric: "views" },
    { key: "viewers", metric: "viewers" },
    { key: "interactions", metric: "total_interactions" },
  ],
  facebook: [
    { key: "views", metric: "page_media_view" },
    { key: "viewers", metric: "page_total_media_view_unique" },
    { key: "interactions", metric: "page_post_engagements" },
  ],
};

const number = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** `profile` or `totals` is null when that answer could not be read. A figure not given is null, never 0. */
export function accountFigures(platform: MetaPlatform, profile: Record<string, unknown> | null, totals: Totals | null): AccountFigure[] {
  return [
    { key: "followers", value: number(profile?.followers), period: "now" },
    // Facebook has no count of a Page's posts, so there is nothing to miss.
    ...(platform === "instagram" ? [{ key: "posts" as const, value: number(profile?.posts), period: "now" as const }] : []),
    ...TOTALS[platform].map(({ key, metric }) => ({ key, value: number(totals?.[metric]), period: "days_28" as const })),
  ];
}
