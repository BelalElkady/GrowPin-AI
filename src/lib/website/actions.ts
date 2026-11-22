"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { READ_COOLDOWN_MS, cooldownRemaining } from "./cooldown";
import { readSite } from "./read-site";

const MAX_URL = 2048;

// The URL as stored with a failed read: no credentials, query or fragment, so a refused address
// never keeps a secret typed into it. Null when it is not a plain http(s) URL.
function storableUrl(raw: string): string | null {
  if (raw.length > MAX_URL || /[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const out = `${u.protocol}//${u.host}${u.pathname}`;
  return out.length <= MAX_URL ? out : null;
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

  let result: Awaited<ReturnType<typeof readSite>>;
  try {
    result = await readSite(trimmed);
  } catch {
    result = { ok: false, error: "unreachable" };
  }

  const { data: id, error } = await supabase.rpc("record_website_snapshot", {
    _client: clientId,
    _url: result.ok ? trimmed : stored,
    _status: result.ok ? "ok" : "failed",
    // The RPC takes null here for an ok read; the generated types omit it.
    _error: (result.ok ? null : result.error) as string,
    _pages: result.ok ? result.pages : [],
    _text: (result.ok ? result.text : null) as string,
  });
  if (error || !id) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { snapshotId: id } };
}
