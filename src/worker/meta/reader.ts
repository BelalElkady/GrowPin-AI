import { z } from "zod";
import { MetaError, metaError, type Fetch } from "@/lib/meta/oauth";

// What the account check's tools read from a connected Instagram account or Facebook Page. Readers only
// ever GET. They never ask for comment text or who commented, only counts. Every failure is a MetaError
// whose message is built here from codes, never from a URL (it holds the token) or Meta's text.

export type PostSummary = {
  id: string;
  date: string;
  format: string;
  caption: string;
  likes: number | null;
  comments: number | null;
  views: number | null;
};

export interface AccountReader {
  profile(): Promise<Record<string, unknown>>;
  // `before` is the cursor of the previous answer's `next`: it pages back to older posts.
  recentPosts(limit: number, before?: string): Promise<{ posts: PostSummary[]; next: string | null }>;
  postInsights(id: string): Promise<Record<string, number | null>>;
  accountInsights(period: "week" | "days_28"): Promise<Record<string, number | null>>;
}

export function withParams(url: string, params: Record<string, string | undefined>): string {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

type Answer = { ok: true; body: unknown } | { ok: false; status: number; body: unknown };

async function send(f: Fetch, url: string): Promise<Answer> {
  let res: Response;
  try {
    res = await f(url);
  } catch {
    throw new MetaError("unavailable", "Could not reach Meta");
  }
  const body: unknown = await res.json().catch(() => null);
  return res.ok ? { ok: true, body } : { ok: false, status: res.status, body };
}

// One GET; a non-2xx answer becomes the MetaError its Graph error code maps to.
export async function graphGet(f: Fetch, url: string): Promise<unknown> {
  const r = await send(f, url);
  if (!r.ok) throw metaError(r.status, r.body);
  return r.body;
}

export function parseAnswer<T>(schema: z.ZodType<T>, body: unknown): T {
  const out = schema.safeParse(body);
  if (!out.success) throw new MetaError("unavailable", "Unexpected answer from Meta");
  return out.data;
}

export const idSchema = z.union([z.string().min(1), z.number()]).transform(String);
export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Graph dates look like 2026-12-13T10:00:00+0000; they come back as ISO strings.
export function isoDate(raw: string | undefined): string {
  if (!raw) return "";
  const t = Date.parse(raw.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(t) ? raw : new Date(t).toISOString();
}

export const pagingSchema = z
  .object({ cursors: z.object({ after: z.string().optional() }).optional(), next: z.string().optional() })
  .nullish();

// The cursor for older posts: Graph's `after`, when it says there is a next page (the fake server never
// does, so a full page also counts).
export function nextCursor(paging: z.infer<typeof pagingSchema>, count: number, limit: number): string | null {
  const after = paging?.cursors?.after;
  return after && (paging?.next || count >= limit) ? after : null;
}

// The metrics a Graph error 100 says it will not give: those missing from the "must be one of the
// following values" list it gives, or else those it names.
function rejectedMetrics(message: string, asked: readonly string[]): string[] {
  const listed = /must be one of the following values:\s*([\s\S]*)$/i.exec(message);
  if (listed) {
    const valid = new Set(listed[1].split(",").map((s) => s.trim().replace(/\.$/, "")));
    return asked.filter((m) => !valid.has(m));
  }
  return asked.filter((m) => new RegExp(`(^|[^a-z_])${m}([^a-z_]|$)`).test(message));
}

const insightsSchema = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      values: z.array(z.object({ value: z.unknown() })).optional(),
      total_value: z.object({ value: z.unknown() }).optional(),
    }),
  ),
});

// A metric's value: a number, or a breakdown by type (reactions by type) summed. Anything else is unknown.
function insightValue(entry: z.infer<typeof insightsSchema>["data"][number]): number | null {
  const v = entry.total_value ? entry.total_value.value : entry.values?.at(-1)?.value;
  if (typeof v === "number") return num(v);
  if (v && typeof v === "object") {
    const parts = Object.values(v as Record<string, unknown>);
    return parts.length > 0 && parts.every((p) => num(p) !== null)
      ? parts.reduce<number>((a, p) => a + (p as number), 0)
      : null;
  }
  return null;
}

// Asks for `metrics`. A metric the API rejects (error code 100) is dropped, the call is made once more
// without it, and it is reported as null, never 0; so is a metric the answer leaves out.
export async function readInsights(
  f: Fetch,
  urlFor: (metrics: string[]) => string,
  metrics: readonly string[],
): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = Object.fromEntries(metrics.map((m) => [m, null]));
  let asked = [...metrics];
  let r = await send(f, urlFor(asked));
  if (!r.ok) {
    const error = (r.body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    const rejected =
      error?.code === 100 && typeof error.message === "string" ? rejectedMetrics(error.message, asked) : [];
    if (rejected.length === 0) throw metaError(r.status, r.body);
    asked = asked.filter((m) => !rejected.includes(m));
    if (asked.length === 0) return out;
    r = await send(f, urlFor(asked));
    if (!r.ok) throw metaError(r.status, r.body);
  }
  for (const entry of parseAnswer(insightsSchema, r.body).data)
    if (asked.includes(entry.name) && out[entry.name] === null) out[entry.name] = insightValue(entry);
  return out;
}
