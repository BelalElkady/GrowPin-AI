"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { listContacts } from "@/lib/contacts/queries";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { type PostContent, type PostLanguage, postIssues } from "@/lib/posts/content";
import type { Channel } from "@/lib/reports/channels";
import { TOKEN_PATTERN } from "@/lib/share/status";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type ApprovalLink, getApprovalLink, getApprovalPage } from "./queries";
import { type Decision, decisionSchema, recordSchema, sendSchema } from "./validate";

// The database checks who may do each of these, the post's status and the link. The channel's text
// limits live in the app, so sending and recording check them here first.

async function signedIn() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

const ready = (p: { channel: string; language: string; content: unknown }) =>
  postIssues(p.channel as Channel, p.language as PostLanguage, p.content as PostContent).length === 0;

// `posts` are named with the edit the sender saw. Like recording, this never looks up a newer one.
// The text checked here was read after the sender saw theirs, so it is that edit or a later one, and
// the database refuses a later one: what is sent is what was checked. The `posts` of an answer are
// those that are not ready.
export async function createApprovalLinkAction(
  rawLocale: Locale,
  contactId: string,
  posts: { id: string; base: number }[],
): Promise<ActionResult<{ id: string }> | { ok: false; error: "post_not_ready"; posts: string[] }> {
  const locale = resolveLocale(rawLocale);
  const parsed = sendSchema.safeParse({ contactId, posts });
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await signedIn();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const ids = parsed.data.posts.map((p) => p.id);
  const read = await supabase.from("posts").select("id, channel, language, content").in("id", ids);
  if (read.error) return { ok: false, error: "unknown" };
  if (read.data.length !== ids.length) return { ok: false, error: "invalid_input" };
  const notReady = read.data.filter((p) => !ready(p)).map((p) => p.id);
  if (notReady.length > 0) return { ok: false, error: "post_not_ready", posts: notReady };
  const { data, error } = await supabase.rpc("create_approval_link", {
    _contact: parsed.data.contactId,
    _posts: ids,
    _bases: parsed.data.posts.map((p) => p.base),
  });
  if (error || !data) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { id: data } };
}

export async function withdrawApprovalLinkAction(rawLocale: Locale, linkId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(linkId)) return { ok: false, error: "invalid_input" };
  const supabase = await signedIn();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("withdraw_approval_link", { _link: linkId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function retryPreviewsAction(rawLocale: Locale, linkId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(linkId)) return { ok: false, error: "invalid_input" };
  const supabase = await signedIn();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("retry_approval_previews", { _link: linkId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

// `base` is the edit the person has read on the page. A newer one is a conflict they must see, so it
// is never looked up here.
export async function recordApprovalAction(rawLocale: Locale, postId: string, contactId: string, base: number, note: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = recordSchema.safeParse({ postId, contactId, base, note });
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await signedIn();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const post = await supabase.from("posts").select("channel, language, content").eq("id", parsed.data.postId).maybeSingle();
  if (post.error) return { ok: false, error: "unknown" };
  if (!post.data) return { ok: false, error: "not_found" };
  if (!ready(post.data)) return { ok: false, error: "post_not_ready" };
  const { error } = await supabase.rpc("record_approval", {
    _post: parsed.data.postId,
    _contact: parsed.data.contactId,
    _base: parsed.data.base,
    _note: parsed.data.note,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

// What the send dialog needs to know about a client, read when it opens. Null when it cannot be read.
export async function approvalOptionsAction(clientId: string): Promise<{ contacts: { id: string; name: string }[]; brandKit: boolean } | null> {
  if (!isUuid(clientId)) return null;
  const supabase = await signedIn();
  if (!supabase) return null;
  const [contacts, client] = await Promise.all([
    listContacts(clientId),
    supabase.from("clients").select("client_brand_kits(client_id), agencies(brand_kits(agency_id))").eq("id", clientId).maybeSingle(),
  ]);
  if (client.error) throw new Error("client not read");
  // The project's own kit, or its agency's.
  const has = (kits: unknown) => (Array.isArray(kits) ? kits.length > 0 : !!kits);
  return { contacts: contacts.map((c) => ({ id: c.id, name: c.name })), brandKit: has(client.data?.client_brand_kits) || has(client.data?.agencies?.brand_kits) };
}

// A link as it stands now, for the panel that waits for its designs. Reads only.
export async function approvalLinkAction(linkId: string): Promise<ApprovalLink | null> {
  return (await signedIn()) ? getApprovalLink(linkId, true) : null;
}

// Public, and only reads: where the client's page stands, asked while its designs are prepared. A
// failed reading is an answer like the others, so the page can go on asking.
export async function approvalStateAction(token: string): Promise<"preparing" | "changed" | "failed"> {
  if (typeof token !== "string") return "changed";
  try {
    return (await getApprovalPage(token))?.preparing ? "preparing" : "changed";
  } catch {
    return "failed";
  }
}

// Public: whoever holds the link answers, signed in or not, but not the agency's own team, which the
// database refuses (not_allowed). A malformed token gets the same answer
// as an unknown, withdrawn or expired one.
export async function decideApprovalAction(
  rawLocale: Locale,
  token: string,
  itemIds: string[],
  decision: Decision,
  note: string | null,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return { ok: false, error: "link_unavailable" };
  const parsed = decisionSchema.safeParse({ itemIds, decision, note });
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("decide_approval", {
    _token: token,
    _items: parsed.data.itemIds,
    _decision: parsed.data.decision,
    // The generated types omit nullability; an approval has no note.
    _note: parsed.data.note as string,
  });
  const code = error ? toErrorCode(error) : null;
  // The page is read again with this answer, or with the one that was there first.
  if (code === null || code === "already_answered") revalidatePath(`/${locale}/a/${token}`);
  return code ? { ok: false, error: code } : { ok: true, data: undefined };
}
