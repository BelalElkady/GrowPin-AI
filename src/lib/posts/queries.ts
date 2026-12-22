import { isUuid } from "@/lib/agency/queries";
import type { Channel } from "@/lib/reports/channels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { currentStatus, type PostContent, type PostLanguage, type PostStatus } from "./content";
import { monthGrid, type PostFilters } from "./filters";

// Reads go through RLS: posts and comments are visible to anyone who can see the client. A failed
// read throws, so it never looks like an empty calendar or an empty post.

export type PostSummary = {
  id: string;
  clientId: string;
  clientName: string;
  channel: Channel;
  topic: string;
  scheduledOn: string | null;
  scheduledTime: string | null; // HH:MM
  status: PostStatus;
  internalReview: boolean;
  editVersion: number;
  // When the client was sent the post it has now.
  waitingSince: string | null;
};

export type PostComment = { id: string; authorName: string | null; body: string; createdAt: string };

export type PostDetail = Omit<PostSummary, "topic" | "waitingSince"> & {
  agencyId: string;
  language: PostLanguage;
  content: PostContent;
  revision: number;
  comments: PostComment[];
};

const PAGE = 1000; // the API returns no more rows than this at once
const hhmm = (time: string | null) => time?.slice(0, 5) ?? null;

// The posts on the month's calendar (with the days around it) and those with no date yet.
export async function listPosts(agencyId: string, filters: PostFilters): Promise<PostSummary[]> {
  if (!isUuid(agencyId)) return [];
  const supabase = await createSupabaseServerClient();
  const days = monthGrid(filters.month, 0);
  const read = async (from: number) => {
    let query = supabase
      .from("posts")
      .select("id, client_id, channel, topic:content->>topic, scheduled_on, scheduled_time, status, edit_version, clients(name, internal_review), approval_items(decision, closed_at, approval_links(created_at, expires_at))")
      .eq("agency_id", agencyId)
      .or(`scheduled_on.is.null,and(scheduled_on.gte.${days[0]},scheduled_on.lte.${days[days.length - 1]})`);
    if (filters.clientId) query = query.eq("client_id", filters.clientId);
    if (filters.channel) query = query.eq("channel", filters.channel);
    // Among the posts with the client are those whose link ran out, which count as ready.
    if (filters.status) query = query.in("status", filters.status === "ready" ? ["ready", "with_client"] : [filters.status]);
    const { data, error } = await query
      .order("scheduled_on")
      .order("scheduled_time")
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    return data;
  };
  const rows = await read(0);
  for (let page = rows; page.length === PAGE; ) {
    page = await read(rows.length);
    rows.push(...page);
  }
  const posts = rows.map((r): PostSummary => {
    const status = currentStatus(r.status as PostStatus, r.approval_items);
    return {
      id: r.id,
      clientId: r.client_id,
      clientName: r.clients?.name ?? "",
      channel: r.channel as Channel,
      topic: (r.topic as string | null) ?? "",
      scheduledOn: r.scheduled_on,
      scheduledTime: hhmm(r.scheduled_time),
      status,
      internalReview: r.clients?.internal_review ?? false,
      editVersion: r.edit_version,
      // The item still open tells when. The post's own last change does not: moving its date resets it.
      waitingSince:
        status === "with_client" ? (r.approval_items.find((i) => !i.decision && !i.closed_at)?.approval_links?.created_at ?? null) : null,
    };
  });
  return filters.status ? posts.filter((p) => p.status === filters.status) : posts;
}

// Null for unknown, malformed or invisible ids.
export async function getPost(id: string): Promise<PostDetail | null> {
  if (!isUuid(id)) return null;
  const supabase = await createSupabaseServerClient();
  const [post, comments] = await Promise.all([
    supabase
      .from("posts")
      .select("id, agency_id, client_id, channel, language, content, scheduled_on, scheduled_time, status, revision, edit_version, clients(name, internal_review), approval_items(decision, closed_at, approval_links(expires_at))")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("work_comments").select("id, author_id, body, created_at").eq("post_id", id).order("created_at"),
  ]);
  if (post.error) throw post.error;
  if (comments.error) throw comments.error;
  const p = post.data;
  if (!p) return null;
  const authors = [...new Set(comments.data.flatMap((c) => c.author_id ?? []))];
  const names = new Map<string, string>();
  if (authors.length > 0) {
    const profiles = await supabase.from("profiles").select("id, full_name").in("id", authors);
    if (profiles.error) throw profiles.error;
    for (const a of profiles.data) names.set(a.id, a.full_name ?? "");
  }
  return {
    id: p.id,
    agencyId: p.agency_id,
    clientId: p.client_id,
    clientName: p.clients?.name ?? "",
    internalReview: p.clients?.internal_review ?? false,
    channel: p.channel as Channel,
    language: p.language as PostLanguage,
    content: p.content as PostContent,
    scheduledOn: p.scheduled_on,
    scheduledTime: hhmm(p.scheduled_time),
    status: currentStatus(p.status as PostStatus, p.approval_items),
    revision: p.revision,
    editVersion: p.edit_version,
    comments: comments.data.map((c) => ({
      id: c.id,
      authorName: c.author_id ? (names.get(c.author_id) ?? null) : null,
      body: c.body,
      createdAt: c.created_at,
    })),
  };
}

// What has been added from a run's calendar: which calendar the run holds now (a re-run replaces it
// under the same run), the positions taken from it, and how many posts came from earlier ones. Null
// for a run that cannot be seen.
export async function calendarPostState(runId: string): Promise<{ version: number; added: number[]; earlierVersion: number } | null> {
  if (!isUuid(runId)) return null;
  const supabase = await createSupabaseServerClient();
  const run = await supabase.from("runs").select("calendar_version").eq("id", runId).maybeSingle();
  if (run.error) throw run.error;
  if (!run.data) return null;
  const version = run.data.calendar_version;
  const [current, earlier] = await Promise.all([
    supabase.from("posts").select("source_position").eq("source_run_id", runId).eq("source_calendar_version", version),
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("source_run_id", runId).lt("source_calendar_version", version),
  ]);
  if (current.error) throw current.error;
  if (earlier.error) throw earlier.error;
  return { version, added: current.data.flatMap((p) => p.source_position ?? []), earlierVersion: earlier.count ?? 0 };
}

// The clients the caller can see, for the filter and the new post dialog.
export async function listClientOptions(agencyId: string): Promise<{ id: string; name: string }[]> {
  if (!isUuid(agencyId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("clients").select("id, name").eq("agency_id", agencyId).order("name");
  if (error) throw error;
  return data;
}
