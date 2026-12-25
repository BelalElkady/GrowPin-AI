import { describe, expect, it } from "vitest";
import { META_GRAPH_VERSION } from "@/lib/meta/endpoints";
import type { MetaEnv } from "@/lib/meta/env";
import { MetaError, type Fetch } from "@/lib/meta/oauth";
import { facebookReader } from "@/worker/meta/facebook";
import { instagramReader } from "@/worker/meta/instagram";
import { FB_PAGE_METRICS, FB_POST_METRICS, IG_ACCOUNT_METRICS, IG_POST_METRICS } from "@/worker/meta/metrics";

const env: MetaEnv = { appId: "app-1", appSecret: "secret-1", loginConfigId: null, fakeBaseUrl: null, testAgencies: null };
const TOKEN = "IGQ-secret-token-123";
const PAGE = "102938475610001";
const IG = "17841400000000001";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

// Scripted fetch: answers with the queued responses in order and records the URLs.
function script(...responses: Response[]) {
  const urls: string[] = [];
  const f: Fetch = async (url) => {
    urls.push(url);
    const next = responses.shift();
    if (!next) throw new Error(`unexpected call to ${url}`);
    return next;
  };
  return { f, urls };
}

const metricList = (url: string) => new URL(url).searchParams.get("metric")?.split(",") ?? [];
const insightsBody = (values: Record<string, unknown>) => ({
  data: Object.entries(values).map(([name, value]) => ({ name, period: "lifetime", values: [{ value }], id: `x/${name}` })),
});
const igPost = (id: string, media_type: string, media_product_type: string) => ({
  id,
  timestamp: "2026-12-13T10:00:00+0000",
  media_type,
  media_product_type,
  caption: `caption ${id}`,
  like_count: 312,
  comments_count: 41,
  permalink: `https://www.instagram.com/p/${id}/`,
});

describe("instagramReader", () => {
  it("maps media types to formats, reels first by media_product_type", async () => {
    const s = script(
      json({
        data: [
          igPost("1", "VIDEO", "REELS"),
          igPost("2", "CAROUSEL_ALBUM", "FEED"),
          igPost("3", "IMAGE", "FEED"),
          igPost("4", "VIDEO", "FEED"),
          igPost("5", "NEW_KIND", "FEED"),
        ],
        paging: { cursors: { before: "0", after: "5" } },
      }),
    );
    const out = await instagramReader(env, IG, TOKEN, s.f).recentPosts(10);
    expect(out.posts.map((p) => p.format)).toEqual(["reel", "carousel", "image", "video", "new_kind"]);
    expect(out.posts[0]).toEqual({
      id: "1",
      date: "2026-12-13T10:00:00.000Z",
      format: "reel",
      caption: "caption 1",
      likes: 312,
      comments: 41,
      views: null,
    });
    expect(out.next).toBeNull();
    const u = new URL(s.urls[0]);
    expect(u.origin + u.pathname).toBe(`https://graph.facebook.com/${META_GRAPH_VERSION}/${IG}/media`);
    expect(u.searchParams.get("limit")).toBe("10");
  });

  it("gives the next cursor when Meta has another page, and sends `before` as Graph's after cursor", async () => {
    const s = script(
      json({ data: [igPost("1", "IMAGE", "FEED")], paging: { cursors: { after: "QVFI" }, next: "https://graph.facebook.com/next" } }),
    );
    const out = await instagramReader(env, IG, TOKEN, s.f).recentPosts(1, "QUJD");
    expect(out.next).toBe("QVFI");
    expect(new URL(s.urls[0]).searchParams.get("after")).toBe("QUJD");
  });

  it("works against the fake Meta server through META_FAKE_BASE_URL", async () => {
    const s = script(json({ id: IG, username: "niledental", name: "Nile Dental", followers_count: 4200, follows_count: 310, media_count: 180 }));
    const profile = await instagramReader({ ...env, fakeBaseUrl: "http://127.0.0.1:3998" }, IG, TOKEN, s.f).profile();
    expect(s.urls[0]).toMatch(/^http:\/\/127\.0\.0\.1:3998\/graph\.facebook\.com\/v\d+\.\d+\/17841400000000001\?/);
    expect(profile).toEqual({ handle: "niledental", name: "Nile Dental", followers: 4200, following: 310, posts: 180 });
  });

  it("a 400 with Graph code 190 throws MetaError token, without the token in its message", async () => {
    const s = script(json({ error: { message: "Error validating access token", type: "OAuthException", code: 190 } }, 400));
    const err = await instagramReader(env, IG, TOKEN, s.f).profile().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaError);
    expect((err as MetaError).kind).toBe("token");
    expect(String((err as Error).message)).not.toContain(TOKEN);
  });

  it("a network failure is MetaError unavailable and never carries the URL", async () => {
    const f: Fetch = async (url) => {
      throw new Error(`connect failed for ${url}`);
    };
    const err = await instagramReader(env, IG, TOKEN, f).recentPosts(5).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaError);
    expect((err as MetaError).kind).toBe("unavailable");
    expect((err as Error).message).not.toContain(TOKEN);
  });

  it("asks for the post metrics from metrics.ts and returns every one", async () => {
    const all = Object.fromEntries(IG_POST_METRICS.map((m, i) => [m, i + 1]));
    const s = script(json(insightsBody(all)));
    const out = await instagramReader(env, IG, TOKEN, s.f).postInsights("17895432101234561");
    expect(metricList(s.urls[0])).toEqual([...IG_POST_METRICS]);
    expect(new URL(s.urls[0]).pathname).toBe(`/${META_GRAPH_VERSION}/17895432101234561/insights`);
    expect(out).toEqual(all);
  });

  it("retries a rejected metric once without it and reports it as null, never 0", async () => {
    const rejected = IG_POST_METRICS[IG_POST_METRICS.length - 1];
    const others = IG_POST_METRICS.filter((m) => m !== rejected);
    const s = script(
      json({ error: { code: 100, message: `(#100) metric[0] must be one of the following values: ${others.join(", ")}` } }, 400),
      json(insightsBody(Object.fromEntries(others.map((m) => [m, 7])))),
    );
    const out = await instagramReader(env, IG, TOKEN, s.f).postInsights("17895432101234561");
    expect(s.urls).toHaveLength(2);
    expect(metricList(s.urls[1])).toEqual(others);
    expect(out[rejected]).toBeNull();
    for (const m of others) expect(out[m]).toBe(7);
  });

  it("drops a metric the error names for this media type", async () => {
    const s = script(
      json({ error: { code: 100, message: "(#100) The Media Insights API does not support the saved metric for this media product type." } }, 400),
      json(insightsBody({ views: 3 })),
    );
    const out = await instagramReader(env, IG, TOKEN, s.f).postInsights("17895432101234561");
    expect(metricList(s.urls[1])).not.toContain("saved");
    expect(out.saved).toBeNull();
    expect(out.views).toBe(3);
  });

  it("a code 100 that names no metric is MetaError unavailable, with no retry", async () => {
    const s = script(json({ error: { code: 100, message: "Unsupported get request." } }, 400));
    const err = await instagramReader(env, IG, TOKEN, s.f).postInsights("123").catch((e: unknown) => e);
    expect((err as MetaError).kind).toBe("unavailable");
    expect(s.urls).toHaveLength(1);
  });

  it("reads account insights as totals over the period's window", async () => {
    const s = script(
      json({
        data: [
          { name: "reach", period: "day", total_value: { value: 18400 } },
          { name: "views", period: "day", total_value: { value: 52300 } },
        ],
      }),
    );
    const before = Math.floor(Date.now() / 1000);
    const out = await instagramReader(env, IG, TOKEN, s.f).accountInsights("days_28");
    const q = new URL(s.urls[0]).searchParams;
    expect(metricList(s.urls[0])).toEqual([...IG_ACCOUNT_METRICS]);
    expect(q.get("metric_type")).toBe("total_value");
    expect(q.get("period")).toBe("day");
    const until = Number(q.get("until"));
    expect(until).toBeGreaterThanOrEqual(before);
    expect(until - Number(q.get("since"))).toBe(28 * 86_400);
    expect(out.reach).toBe(18400);
    expect(out.views).toBe(52300);
    // A metric the answer leaves out is unknown, not zero.
    for (const m of IG_ACCOUNT_METRICS.filter((m) => m !== "reach" && m !== "views")) expect(out[m]).toBeNull();
  });
});

describe("facebookReader", () => {
  const fbPost = (n: string, type: string | null, reactions: number, comments: number) => ({
    id: `${PAGE}_${n}`,
    created_time: "2026-12-12T12:00:00+0000",
    message: `message ${n}`,
    ...(type ? { attachments: { data: [{ media_type: type }] } } : {}),
    reactions: { data: [], summary: { total_count: reactions } },
    comments: { data: [], summary: { total_count: comments } },
    shares: { count: 4 },
  });

  it("maps the Page's posts with reaction and comment counts", async () => {
    const s = script(
      json({
        data: [fbPost("17841400000000011", "video", 124, 17), fbPost("17841400000000012", "album", 96, 11), fbPost("17841400000000013", "photo", 210, 32), fbPost("17841400000000014", null, 5, 0)],
        paging: { cursors: { before: "0", after: "4" } },
      }),
    );
    const out = await facebookReader(env, PAGE, TOKEN, s.f).recentPosts(10);
    expect(out.posts.map((p) => p.format)).toEqual(["video", "carousel", "image", "text"]);
    expect(out.posts[0]).toEqual({
      id: `${PAGE}_17841400000000011`,
      date: "2026-12-12T12:00:00.000Z",
      format: "video",
      caption: "message 17841400000000011",
      likes: 124,
      comments: 17,
      views: null,
    });
    expect(out.next).toBeNull();
    expect(new URL(s.urls[0]).pathname).toBe(`/${META_GRAPH_VERSION}/${PAGE}/published_posts`);
  });

  it("reads the profile of the Page", async () => {
    const s = script(json({ id: PAGE, name: "Nile Dental Cairo", fan_count: 2600, followers_count: 2750 }));
    expect(await facebookReader(env, PAGE, TOKEN, s.f).profile()).toEqual({
      name: "Nile Dental Cairo",
      category: null,
      followers: 2750,
      fans: 2600,
    });
  });

  it("sums a metric Meta gives by type (reactions by type)", async () => {
    const s = script(json(insightsBody({ post_media_view: 2960, post_reactions_by_type_total: { like: 100, love: 24 } })));
    const out = await facebookReader(env, PAGE, TOKEN, s.f).postInsights(`${PAGE}_17841400000000011`);
    expect(metricList(s.urls[0])).toEqual([...FB_POST_METRICS]);
    expect(out.post_reactions_by_type_total).toBe(124);
    expect(out.post_media_view).toBe(2960);
  });

  it("refuses a post id of another Page without calling Meta", async () => {
    const s = script();
    const err = await facebookReader(env, PAGE, TOKEN, s.f).postInsights("999999999999999_17841400000000011").catch((e: unknown) => e);
    expect((err as MetaError).kind).toBe("not_found");
    expect(s.urls).toHaveLength(0);
  });

  it("asks for Page insights for the period, the last value of each metric", async () => {
    const s = script(
      json({ data: [{ name: "page_media_view", period: "week", values: [{ value: 1 }, { value: 40100 }] }] }),
    );
    const out = await facebookReader(env, PAGE, TOKEN, s.f).accountInsights("week");
    expect(metricList(s.urls[0])).toEqual([...FB_PAGE_METRICS]);
    expect(new URL(s.urls[0]).searchParams.get("period")).toBe("week");
    expect(out.page_media_view).toBe(40100);
  });

  it("a 400 with Graph code 190 throws MetaError token", async () => {
    const s = script(json({ error: { code: 190, message: "Session invalidated" } }, 400));
    const err = await facebookReader(env, PAGE, TOKEN, s.f).recentPosts(5).catch((e: unknown) => e);
    expect((err as MetaError).kind).toBe("token");
  });
});

describe("what the readers ask Meta for", () => {
  it("never asks for comment text or commenters, only counts", async () => {
    const urls: string[] = [];
    const f: Fetch = async (url) => {
      urls.push(url);
      return json({ data: [], paging: {} });
    };
    const ig = instagramReader(env, IG, TOKEN, f);
    const fb = facebookReader(env, PAGE, TOKEN, f);
    for (const r of [ig, fb]) {
      await r.profile().catch(() => undefined);
      await r.recentPosts(30, "abc");
      await r.postInsights(r === ig ? "17895432101234561" : `${PAGE}_17841400000000011`);
      await r.accountInsights("week");
    }
    expect(urls.length).toBe(8);
    for (const raw of urls) {
      const url = decodeURIComponent(raw);
      expect(url).not.toContain("comments{");
      expect(url).not.toContain("from");
      expect(url).not.toMatch(/comments\.limit\((?!0\))/);
    }
  });
});
