// A stand-in for Meta (Instagram and Facebook sign-in and the Graph API) for the e2e app server and
// the local job runner, which reach it through META_FAKE_BASE_URL. Paths are `/<host>/<path>`, the
// way `metaUrl` builds them, e.g. `/graph.instagram.com/v25.0/me`. Answers are fixed so tests can
// assert them: ids are 17-digit strings, post dates are relative to now, counts never change.
// A request whose token is `revoked` answers 400 with Graph error code 190 (token rejected).
import { createServer } from "node:http";

const PORT = 3998;
const APP_ID = "test-app";
const APP_SECRET = "test-secret";
const DAY = 86_400_000;

// --- Instagram -------------------------------------------------------------------------------
const IG_USER = "1789";
const IG_PROFILE = {
  user_id: IG_USER,
  id: IG_USER,
  username: "niledental",
  name: "Nile Dental",
  account_type: "BUSINESS",
  followers_count: 4200,
  follows_count: 310,
  media_count: 180,
};
// media_type is what the Graph API gives (a reel is a VIDEO whose media_product_type is REELS).
const IG_POSTS = [
  { id: "17895432101234561", daysAgo: 2, media_type: "VIDEO", media_product_type: "REELS", caption: "Meet Dr. Salma: three tips for whiter teeth at home.", like_count: 312, comments_count: 41 },
  { id: "17895432101234562", daysAgo: 6, media_type: "CAROUSEL_ALBUM", media_product_type: "FEED", caption: "Before and after: a smile makeover in four visits.", like_count: 198, comments_count: 23 },
  { id: "17895432101234563", daysAgo: 11, media_type: "IMAGE", media_product_type: "FEED", caption: "Our Heliopolis clinic is open on Fridays from 2 pm.", like_count: 87, comments_count: 6 },
  { id: "17895432101234564", daysAgo: 17, media_type: "VIDEO", media_product_type: "REELS", caption: "What happens at your first check-up, in 30 seconds.", like_count: 264, comments_count: 35 },
  { id: "17895432101234565", daysAgo: 25, media_type: "IMAGE", media_product_type: "FEED", caption: "Eid offer: a free cleaning with every whitening session.", like_count: 143, comments_count: 18 },
];
const IG_POST_METRICS = { reach: 2150, views: 3480, saved: 57, shares: 22, total_interactions: 412, likes: 312, comments: 41 };
const IG_ACCOUNT_METRICS = { reach: 18400, views: 52300, follower_count: 96, accounts_engaged: 1210, total_interactions: 3920 };

// --- Facebook --------------------------------------------------------------------------------
const FB_USER = "fbuser";
const FB_PAGES = [
  { id: "102938475610001", name: "Nile Dental Cairo", access_token: "fb-page-cairo", fan_count: 2600, followers_count: 2750 },
  { id: "102938475610002", name: "Nile Dental Giza", access_token: "fb-page-giza", fan_count: 1900, followers_count: 2010 },
];
const FB_POSTS = [
  { n: "17841400000000011", daysAgo: 3, type: "video", message: "A day at Nile Dental, from the first coffee to the last patient.", reactions: 124, comments: 17, shares: 9 },
  { n: "17841400000000012", daysAgo: 8, type: "album", message: "Our new clinic, room by room.", reactions: 96, comments: 11, shares: 4 },
  { n: "17841400000000013", daysAgo: 13, type: "photo", message: "Free check-ups for children every Saturday this month.", reactions: 210, comments: 32, shares: 27 },
  { n: "17841400000000014", daysAgo: 20, type: "photo", message: "Meet the team: Dr. Karim, our orthodontist.", reactions: 75, comments: 8, shares: 2 },
  { n: "17841400000000015", daysAgo: 27, type: "video", message: "How to floss properly, in one minute.", reactions: 158, comments: 21, shares: 15 },
];
const FB_POST_METRICS = { post_impressions_unique: 1840, post_media_view: 2960, post_clicks: 133, post_reactions_by_type_total: 124 };
const FB_PAGE_METRICS = { page_impressions_unique: 15200, page_media_view: 40100, page_daily_follows_unique: 64, page_post_engagements: 2870 };

// Metrics Meta has removed: asking for one fails the whole call with error code 100, as Graph does.
const REMOVED_METRICS = new Set(["impressions", "plays", "video_views", "post_impressions", "page_impressions"]);

const iso = (daysAgo, hour = 10) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().replace(".000Z", "+0000");
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
}
const graphError = (res, code, message) => send(res, 400, { error: { message, type: "OAuthException", code } });

function insights(res, requested, table, period) {
  const names = (requested ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const bad = names.find((m) => REMOVED_METRICS.has(m) || !(m in table));
  if (names.length === 0 || bad)
    return graphError(res, 100, `(#100) metric[0] must be one of the following values: ${Object.keys(table).join(", ")}`);
  send(res, 200, {
    data: names.map((name) => ({
      name,
      period,
      title: name,
      values: [{ value: table[name] }],
      total_value: { value: table[name] },
      id: `insight/${name}/${period}`,
    })),
  });
}

function igPost(p) {
  return {
    id: p.id,
    timestamp: iso(p.daysAgo),
    media_type: p.media_type,
    media_product_type: p.media_product_type,
    caption: p.caption,
    like_count: p.like_count,
    comments_count: p.comments_count,
    permalink: `https://www.instagram.com/p/${p.id}/`,
  };
}

function fbPost(page, p) {
  return {
    id: `${page.id}_${p.n}`,
    created_time: iso(p.daysAgo, 12),
    message: p.message,
    attachments: { data: [{ media_type: p.type }] },
    reactions: { data: [], summary: { total_count: p.reactions } },
    likes: { data: [], summary: { total_count: p.reactions } },
    comments: { data: [], summary: { total_count: p.comments } },
    shares: { count: p.shares },
    permalink_url: `https://www.facebook.com/${page.id}/posts/${p.n}`,
  };
}

// Applies `limit` and `before`/`after` cursors (a cursor is an index) to a list.
function pageOf(list, q) {
  const limit = Math.min(Math.max(Number(q.get("limit")) || 25, 1), 100);
  const start = Number(q.get("after") ?? 0) || 0;
  const data = list.slice(start, start + limit);
  const end = start + data.length;
  return { data, paging: { cursors: { before: String(start), after: String(end) } } };
}

function redirectBack(res, q, code) {
  const target = new URL(q.get("redirect_uri"));
  if (q.get("client_id") !== APP_ID) target.searchParams.set("error", "invalid_client");
  else target.searchParams.set("code", code);
  target.searchParams.set("state", q.get("state") ?? "");
  res.writeHead(302, { location: target.toString() }).end();
}

async function formOf(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return new URLSearchParams(body);
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const q = url.searchParams;
  const [, host = "", ...rest] = url.pathname.split("/");
  // The Graph version segment (v25.0) is optional, so any version works.
  const parts = rest.filter((p, i) => !(i === 0 && /^v\d+\.\d+$/.test(p)));
  const path = `/${parts.join("/")}`;
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
  const token = q.get("access_token") ?? bearer ?? null;

  if (url.pathname === "/") return send(res, 200, { ok: true });
  if (token === "revoked") return graphError(res, 190, "Error validating access token: The session has been invalidated.");

  // Sign-in pages: the person "approves" at once and goes back with a code.
  if (host === "www.instagram.com" && path === "/oauth/authorize") return redirectBack(res, q, "igcode");
  if (host === "www.facebook.com" && path === "/dialog/oauth") return redirectBack(res, q, "fbcode");

  if (host === "api.instagram.com" && path === "/oauth/access_token" && req.method === "POST") {
    const form = await formOf(req);
    if (form.get("client_secret") !== APP_SECRET || form.get("code") !== "igcode")
      return send(res, 400, { error_type: "OAuthException", code: 400, error_message: "Invalid code" });
    return send(res, 200, { access_token: "ig-short", user_id: Number(IG_USER), permissions: ["instagram_business_basic"] });
  }

  if (host === "graph.instagram.com") {
    if (path === "/access_token") {
      if (q.get("client_secret") !== APP_SECRET || q.get("access_token") !== "ig-short")
        return graphError(res, 190, "Invalid short-lived token");
      return send(res, 200, { access_token: "ig-long", token_type: "bearer", expires_in: 5_184_000 });
    }
    if (path === "/refresh_access_token") return send(res, 200, { access_token: "ig-long", token_type: "bearer", expires_in: 5_184_000 });
    if (!token) return graphError(res, 190, "An active access token must be used");
    if (path === "/me" || path === `/${IG_USER}`) return send(res, 200, IG_PROFILE);
    if (path === "/me/media" || path === `/${IG_USER}/media`) return send(res, 200, pageOf(IG_POSTS.map(igPost), q));
    if (path === "/me/insights" || path === `/${IG_USER}/insights`)
      return insights(res, q.get("metric"), IG_ACCOUNT_METRICS, q.get("period") ?? "day");
    const media = /^\/(\d{17})(\/insights)?$/.exec(path);
    const post = media && IG_POSTS.find((p) => p.id === media[1]);
    if (post && media[2]) return insights(res, q.get("metric"), { ...IG_POST_METRICS, likes: post.like_count, comments: post.comments_count }, "lifetime");
    if (post) return send(res, 200, igPost(post));
    return graphError(res, 100, "Unsupported get request");
  }

  if (host === "graph.facebook.com") {
    if (path === "/oauth/access_token") {
      if (q.get("client_id") !== APP_ID || q.get("client_secret") !== APP_SECRET) return graphError(res, 101, "Invalid client");
      if (q.get("grant_type") === "fb_exchange_token")
        return q.get("fb_exchange_token") === "fb-short"
          ? send(res, 200, { access_token: "fb-long", token_type: "bearer", expires_in: 5_184_000 })
          : graphError(res, 190, "Invalid token");
      return q.get("code") === "fbcode"
        ? send(res, 200, { access_token: "fb-short", token_type: "bearer", expires_in: 3600 })
        : graphError(res, 100, "Invalid verification code format.");
    }
    if (!token) return graphError(res, 190, "An active access token must be used");
    if (path === "/me") return send(res, 200, { id: FB_USER, name: "Sara Owner" });
    if (path === "/me/accounts")
      return send(res, 200, pageOf(FB_PAGES.map(({ id, name, access_token }) => ({ id, name, access_token, category: "Dentist & Dental Office" })), q));
    const pageMatch = /^\/(\d{15})(\/(posts|published_posts|feed|insights))?$/.exec(path);
    const page = pageMatch && FB_PAGES.find((p) => p.id === pageMatch[1]);
    if (page && pageMatch[3] === "insights") return insights(res, q.get("metric"), FB_PAGE_METRICS, q.get("period") ?? "day");
    if (page && pageMatch[3]) return send(res, 200, pageOf(FB_POSTS.map((p) => fbPost(page, p)), q));
    if (page) return send(res, 200, { id: page.id, name: page.name, fan_count: page.fan_count, followers_count: page.followers_count });
    const postMatch = /^\/(\d{15})_(\d{17})(\/insights)?$/.exec(path);
    const fbPostRow = postMatch && FB_POSTS.find((p) => p.n === postMatch[2]);
    const postPage = postMatch && FB_PAGES.find((p) => p.id === postMatch[1]);
    if (fbPostRow && postPage && postMatch[3])
      return insights(res, q.get("metric"), { ...FB_POST_METRICS, post_reactions_by_type_total: fbPostRow.reactions }, "lifetime");
    if (fbPostRow && postPage) return send(res, 200, fbPost(postPage, fbPostRow));
    return graphError(res, 100, "Unsupported get request");
  }

  send(res, 404, { error: { message: "unknown path", code: 803 } });
}).listen(PORT, "127.0.0.1");
