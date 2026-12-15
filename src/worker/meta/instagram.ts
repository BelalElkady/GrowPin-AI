import { z } from "zod";
import { META_GRAPH_VERSION } from "@/lib/meta/endpoints";
import { metaUrl, type MetaEnv } from "@/lib/meta/env";
import { MetaError, type Fetch } from "@/lib/meta/oauth";
import { IG_ACCOUNT_METRICS, IG_POST_METRICS } from "./metrics";
import {
  graphGet,
  idSchema,
  isoDate,
  nextCursor,
  num,
  pagingSchema,
  parseAnswer,
  readInsights,
  withParams,
  type AccountReader,
} from "./reader";

// Instagram API with Instagram Login (graph.instagram.com), read-only. Counts only: no comment text.
const PROFILE_FIELDS = "user_id,username,name,account_type,followers_count,follows_count,media_count";
const MEDIA_FIELDS = "id,timestamp,media_type,media_product_type,caption,like_count,comments_count";
const DAY_SECONDS = 86_400;

const profileSchema = z.object({
  username: z.string(),
  name: z.string().nullish(),
  account_type: z.string().nullish(),
  followers_count: z.unknown(),
  follows_count: z.unknown(),
  media_count: z.unknown(),
});

const mediaSchema = z.object({
  data: z.array(
    z.object({
      id: idSchema,
      timestamp: z.string().optional(),
      media_type: z.string().optional(),
      media_product_type: z.string().optional(),
      caption: z.string().nullish(),
      like_count: z.unknown(),
      comments_count: z.unknown(),
    }),
  ),
  paging: pagingSchema,
});

// A reel is a VIDEO whose media_product_type is REELS, so the product type is read first.
function format(mediaType: string | undefined, productType: string | undefined): string {
  if (productType === "REELS") return "reel";
  if (productType === "STORY") return "story";
  if (mediaType === "CAROUSEL_ALBUM") return "carousel";
  return (mediaType ?? "unknown").toLowerCase();
}

export function instagramReader(env: MetaEnv, token: string, f: Fetch): AccountReader {
  const url = (path: string, params: Record<string, string | undefined>) =>
    withParams(metaUrl(env, "graph.instagram.com", `/${META_GRAPH_VERSION}${path}`), { ...params, access_token: token });

  return {
    async profile() {
      const p = parseAnswer(profileSchema, await graphGet(f, url("/me", { fields: PROFILE_FIELDS })));
      return {
        handle: p.username,
        name: p.name ?? null,
        account_type: p.account_type ?? null,
        followers: num(p.followers_count),
        following: num(p.follows_count),
        posts: num(p.media_count),
      };
    },

    async recentPosts(limit, before) {
      const body = parseAnswer(
        mediaSchema,
        await graphGet(f, url("/me/media", { fields: MEDIA_FIELDS, limit: String(limit), after: before })),
      );
      return {
        posts: body.data.map((m) => ({
          id: m.id,
          date: isoDate(m.timestamp),
          format: format(m.media_type, m.media_product_type),
          caption: m.caption ?? "",
          likes: num(m.like_count),
          comments: num(m.comments_count),
          views: null,
        })),
        next: nextCursor(body.paging, body.data.length, limit),
      };
    },

    async postInsights(id) {
      if (!/^\d{1,40}$/.test(id)) throw new MetaError("not_found", "No such post on this account");
      return readInsights(f, (m) => url(`/${id}/insights`, { metric: m.join(",") }), IG_POST_METRICS);
    },

    // Instagram gives account totals per day over a since/until window, so the period is that window.
    async accountInsights(period) {
      const until = Math.floor(Date.now() / 1000);
      const since = until - (period === "week" ? 7 : 28) * DAY_SECONDS;
      return readInsights(
        f,
        (m) =>
          url("/me/insights", {
            metric: m.join(","),
            period: "day",
            metric_type: "total_value",
            since: String(since),
            until: String(until),
          }),
        IG_ACCOUNT_METRICS,
      );
    },
  };
}
