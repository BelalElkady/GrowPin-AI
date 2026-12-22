"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { CALENDAR_MAX } from "@/lib/reports/calendar";
import { CHANNELS } from "@/lib/reports/channels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { POST_LANGUAGES } from "./content";

// One action per RPC. The database checks the right to edit the client, the post's status, and the
// shape, keys and size of its text. The channel's limits do not stop a save: a draft may break them
// and is only kept from being sent.

const day = z.iso.date().nullable();
const time = z.iso.time({ precision: -1 }).nullable();
const content = z.record(z.string(), z.string());
const version = z.number().int().positive();
const positions = z.array(z.number().int().min(1).max(CALENDAR_MAX)).min(1).max(CALENDAR_MAX);
const newPost = z.object({
  clientId: z.guid(),
  channel: z.enum(CHANNELS),
  language: z.enum(POST_LANGUAGES),
  topic: z.string().trim().max(500),
  on: day,
  time,
});

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;
type Result<T> = { data: T; error: unknown };

async function call<T>(rawLocale: Locale, valid: boolean, rpc: (supabase: Client) => PromiseLike<Result<T>>): Promise<ActionResult<T>> {
  const locale = resolveLocale(rawLocale);
  if (!valid) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data, error } = await rpc(supabase);
  // Nothing is refreshed on failure, so what was typed stays on screen.
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data };
}

async function run(rawLocale: Locale, valid: boolean, rpc: (supabase: Client) => PromiseLike<Result<unknown>>): Promise<ActionResult> {
  const res = await call(rawLocale, valid, rpc);
  return res.ok ? { ok: true, data: undefined } : res;
}

export async function createPostAction(locale: Locale, input: z.input<typeof newPost>): Promise<ActionResult<{ id: string }>> {
  const parsed = newPost.safeParse(input);
  const p = parsed.data!;
  const res = await call(locale, parsed.success && !(p.time && !p.on), (s) =>
    s.rpc("create_post", {
      _client: p.clientId,
      _channel: p.channel,
      _language: p.language,
      _content: p.topic ? { topic: p.topic } : {},
      // The generated types omit nullability; a post may have no date or no time.
      _on: p.on as string,
      _time: p.time as string,
    }),
  );
  return res.ok ? { ok: true, data: { id: res.data as string } } : res;
}

// The text of these posts is read from the run by the database; the browser only says which.
export async function addCalendarPostsAction(
  locale: Locale,
  runId: string,
  calendar: number,
  chosen: number[],
  override: boolean,
): Promise<ActionResult<{ count: number }>> {
  const parsed = positions.safeParse(chosen);
  const res = await call(locale, isUuid(runId) && version.safeParse(calendar).success && parsed.success && typeof override === "boolean", (s) =>
    s.rpc("add_calendar_posts", { _run: runId, _version: calendar, _positions: parsed.data!, _override: override }),
  );
  return res.ok ? { ok: true, data: { count: res.data as number } } : res;
}

export async function savePostAction(locale: Locale, postId: string, base: number, input: Record<string, string>): Promise<ActionResult<{ version: number }>> {
  const parsed = content.safeParse(input);
  const res = await call(locale, isUuid(postId) && version.safeParse(base).success && parsed.success, (s) =>
    s.rpc("save_post", { _post: postId, _base: base, _content: parsed.data! }),
  );
  return res.ok ? { ok: true, data: { version: res.data as number } } : res;
}

export async function schedulePostAction(locale: Locale, postId: string, on: string | null, at: string | null): Promise<ActionResult> {
  const valid = isUuid(postId) && day.safeParse(on).success && time.safeParse(at).success && !(at && !on);
  return run(locale, valid, (s) => s.rpc("schedule_post", { _post: postId, _on: on as string, _time: at as string }));
}

export async function submitForReviewAction(locale: Locale, postId: string): Promise<ActionResult> {
  return run(locale, isUuid(postId), (s) => s.rpc("submit_for_review", { _post: postId }));
}

export async function approveInternalAction(locale: Locale, postId: string, base: number): Promise<ActionResult> {
  return run(locale, isUuid(postId) && version.safeParse(base).success, (s) => s.rpc("approve_internal", { _post: postId, _base: base }));
}

export async function returnToDraftAction(locale: Locale, postId: string): Promise<ActionResult> {
  return run(locale, isUuid(postId), (s) => s.rpc("return_to_draft", { _post: postId }));
}

export async function markPostedAction(locale: Locale, postId: string): Promise<ActionResult> {
  return run(locale, isUuid(postId), (s) => s.rpc("mark_posted", { _post: postId }));
}

export async function unmarkPostedAction(locale: Locale, postId: string): Promise<ActionResult> {
  return run(locale, isUuid(postId), (s) => s.rpc("unmark_posted", { _post: postId }));
}

export async function deletePostAction(locale: Locale, postId: string): Promise<ActionResult> {
  return run(locale, isUuid(postId), (s) => s.rpc("delete_post", { _post: postId }));
}

export async function addCommentAction(locale: Locale, postId: string, body: string): Promise<ActionResult> {
  const text = typeof body === "string" ? body.trim() : "";
  return run(locale, isUuid(postId) && text.length > 0 && text.length <= 4000, (s) => s.rpc("add_post_comment", { _post: postId, _body: text }));
}
