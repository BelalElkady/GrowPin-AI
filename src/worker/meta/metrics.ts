// The only place Graph API metric names live. Meta renames and removes metrics often (impressions became
// views in 2025; the *_impressions_unique reach metrics were removed by June 2026), so every list below is marked
// for checking. A name the API rejects (error code 100) is dropped, retried once without it and reported
// as null, so a stale name costs that one number, never the call.

// Instagram media insights (graph.facebook.com/{media-id}/insights): reels and feed posts.
// confirm against the Graph API changelog
export const IG_POST_METRICS = ["views", "reach", "saved", "shares", "likes", "comments", "total_interactions"] as const;

// Instagram account insights (graph.facebook.com/{ig-user-id}/insights, period=day, metric_type=total_value over a
// since/until window). Meta suggests `viewers` over `reach`; both are asked for while `reach` lasts. follower_count is not among them: it cannot be
// asked for as a total, and the profile gives it.
// confirm against the Graph API changelog
export const IG_ACCOUNT_METRICS = [
  "views",
  "reach",
  "viewers",
  "accounts_engaged",
  "total_interactions",
] as const;

// Facebook post insights (graph.facebook.com/{page-id}_{post-id}/insights). post_media_view replaced
// post_impressions; post_total_media_view_unique replaced post_impressions_unique.
// confirm against the Graph API changelog
export const FB_POST_METRICS = [
  "post_media_view",
  "post_total_media_view_unique",
  "post_clicks",
  "post_reactions_by_type_total",
] as const;

// Facebook Page insights (graph.facebook.com/{page-id}/insights, period=week or days_28). page_media_view
// replaced page_impressions; page_total_media_view_unique replaced page_impressions_unique.
// confirm against the Graph API changelog
export const FB_PAGE_METRICS = [
  "page_media_view",
  "page_total_media_view_unique",
  "page_post_engagements",
  "page_daily_follows_unique",
] as const;
