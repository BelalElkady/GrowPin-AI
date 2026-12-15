import { z } from "zod";
import { META_GRAPH_VERSION } from "@/lib/meta/endpoints";
import { metaUrl, type MetaEnv } from "@/lib/meta/env";
import { MetaError, type Fetch } from "@/lib/meta/oauth";
import { FB_PAGE_METRICS, FB_POST_METRICS } from "./metrics";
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

// One Facebook Page (graph.facebook.com, with the Page token), read-only. Reactions and comments are
// asked for as summary counts with limit(0), so no comment and no person is ever returned.
const PROFILE_FIELDS = "name,category,fan_count,followers_count";
const POST_FIELDS =
  "id,created_time,message,attachments{media_type},reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)";

const profileSchema = z.object({
  name: z.string(),
  category: z.string().nullish(),
  fan_count: z.unknown(),
  followers_count: z.unknown(),
});

const total = z.object({ summary: z.object({ total_count: z.unknown() }).optional() }).optional();
const postsSchema = z.object({
  data: z.array(
    z.object({
      id: idSchema,
      created_time: z.string().optional(),
      message: z.string().nullish(),
      attachments: z.object({ data: z.array(z.object({ media_type: z.string().optional() })) }).optional(),
      reactions: total,
      comments: total,
    }),
  ),
  paging: pagingSchema,
});

const FORMATS: Record<string, string> = { photo: "image", album: "carousel", video: "video" };

function format(mediaType: string | undefined): string {
  if (!mediaType) return "text";
  const t = mediaType.toLowerCase();
  return FORMATS[t] ?? t;
}

export function facebookReader(env: MetaEnv, pageId: string, token: string, f: Fetch): AccountReader {
  const url = (path: string, params: Record<string, string | undefined>) =>
    withParams(metaUrl(env, "graph.facebook.com", `/${META_GRAPH_VERSION}${path}`), { ...params, access_token: token });

  return {
    async profile() {
      const p = parseAnswer(profileSchema, await graphGet(f, url(`/${pageId}`, { fields: PROFILE_FIELDS })));
      return { name: p.name, category: p.category ?? null, followers: num(p.followers_count), fans: num(p.fan_count) };
    },

    async recentPosts(limit, before) {
      const body = parseAnswer(
        postsSchema,
        await graphGet(f, url(`/${pageId}/published_posts`, { fields: POST_FIELDS, limit: String(limit), after: before })),
      );
      return {
        posts: body.data.map((p) => ({
          id: p.id,
          date: isoDate(p.created_time),
          format: format(p.attachments?.data[0]?.media_type),
          caption: p.message ?? "",
          likes: num(p.reactions?.summary?.total_count),
          comments: num(p.comments?.summary?.total_count),
          views: null,
        })),
        next: nextCursor(body.paging, body.data.length, limit),
      };
    },

    // Only posts of this Page: a Page token can read other public posts, which are not this account's.
    async postInsights(id) {
      if (!id.startsWith(`${pageId}_`) || !/^\d+_\d+$/.test(id))
        throw new MetaError("not_found", "No such post on this Page");
      return readInsights(f, (m) => url(`/${id}/insights`, { metric: m.join(",") }), FB_POST_METRICS);
    },

    async accountInsights(period) {
      return readInsights(f, (m) => url(`/${pageId}/insights`, { metric: m.join(","), period }), FB_PAGE_METRICS);
    },
  };
}
