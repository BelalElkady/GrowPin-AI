"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { READ_COOLDOWN_MS, cooldownRemaining } from "./cooldown";
import { readSite } from "./read-site";
import { storableUrl } from "./stored-url";

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// Fetches the site and stores the outcome, good or bad. The caller has checked who is asking.
async function readAndRecord(
  supabase: Supabase,
  clientId: string,
  url: string,
  stored: string,
): Promise<ActionResult<{ snapshotId: string; read: boolean }>> {
  let result: Awaited<ReturnType<typeof readSite>>;
  try {
    result = await readSite(url);
  } catch {
    result = { ok: false, error: "unreachable" };
  }
  const { data: id, error } = await supabase.rpc("record_website_snapshot", {
    _client: clientId,
    _url: result.ok ? url : stored,
    _status: result.ok ? "ok" : "failed",
    // The RPC takes null here for an ok read; the generated types omit it.
    _error: (result.ok ? null : result.error) as string,
    _pages: result.ok ? result.pages : [],
    _text: (result.ok ? result.text : null) as string,
  });
  if (error || !id) return { ok: false, error: toErrorCode(error) };
  return { ok: true, data: { snapshotId: id, read: result.ok } };
}

// Reads the site and records the outcome. A failed read is recorded and returned as ok: the panel
// shows the reason code translated and claims nothing. Only an id leaves this function; the page
// text goes to the database and is never logged.
export async function readWebsiteAction(
  rawLocale: Locale,
  clientId: string,
  url: string,
): Promise<ActionResult<{ snapshotId: string }>> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId) || typeof url !== "string")
    return { ok: false, error: "invalid_input" };
  const trimmed = url.trim();
  const stored = storableUrl(trimmed);
  if (!stored) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };

  // Authorize before anything else: only an editor of this client may trigger a fetch, so no
  // other caller can use the reader as a request relay. The rate limit and the fetch come after.
  const can = await supabase.rpc("can_edit_client", { _client: clientId });
  if (can.error) return { ok: false, error: toErrorCode(can.error) };
  if (can.data !== true) return { ok: false, error: "not_allowed" };

  // Rate limit next, before any network access.
  const latest = await supabase
    .from("website_snapshots")
    .select("fetched_at")
    .eq("client_id", clientId)
    .order("fetched_at", { ascending: false })
    .limit(1);
  if (latest.error) return { ok: false, error: toErrorCode(latest.error) };
  if (
    cooldownRemaining(
      latest.data?.[0]?.fetched_at ?? null,
      Date.now(),
      READ_COOLDOWN_MS,
    ) > 0
  )
    return { ok: false, error: "rate_limited" };

  const res = await readAndRecord(supabase, clientId, trimmed, stored);
  if (!res.ok) return res;
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { snapshotId: res.data.snapshotId } };
}

// Reads the project's website for the setup's Business step and queues its answers. It returns at
// once and works after the response, so the person can type, save or leave meanwhile; the page looks
// for the result. The database decides whether a reading may start, so a reload or a second tab
// starts nothing.
export async function startWebsiteFillAction(rawLocale: Locale, clientId: string): Promise<ActionResult<{ started: boolean }>> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  // Also refuses anyone who may not edit the project, before any network access.
  const started = await supabase.rpc("start_website_read", { _client: clientId });
  if (started.error) return { ok: false, error: toErrorCode(started.error) };
  if (started.data !== true) return { ok: true, data: { started: false } };
  const { data: read } = await supabase.from("website_reads").select("url").eq("client_id", clientId).maybeSingle();
  const stored = read && storableUrl(read.url);
  if (!stored) return { ok: false, error: "invalid_input" };
  after(async () => {
    try {
      const res = await readAndRecord(supabase, clientId, read.url, stored);
      if (res.ok && res.data.read)
        await supabase.rpc("request_website_answers", { _snapshot: res.data.snapshotId, _language: locale });
    } catch {
      // Nothing was stored: the page stops waiting by itself and offers to try again.
      console.error("website reading for setup failed", clientId);
    }
  });
  return { ok: true, data: { started: true } };
}
