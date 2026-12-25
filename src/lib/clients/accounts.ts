"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import type { MetaPlatform } from "@/lib/meta/oauth";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// A client's connected Instagram and Facebook accounts. Tokens never come here: the table grants
// browsers only the columns below, and connecting happens in the /api/meta routes.

export type ConnectedAccount = {
  id: string;
  platform: MetaPlatform;
  handle: string;
  displayName: string | null;
  status: "connected" | "expired";
  tokenExpiresAt: string | null;
  connectedAt: string;
};

export async function listClientAccounts(clientId: string): Promise<ConnectedAccount[]> {
  if (!isUuid(clientId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("client_accounts")
    .select("id, platform, handle, display_name, status, token_expires_at, connected_at")
    .eq("client_id", clientId)
    .order("platform", { ascending: false }));
  return (data ?? []).map((a) => ({
    id: a.id,
    platform: a.platform as MetaPlatform,
    handle: a.handle,
    displayName: a.display_name,
    status: a.status === "expired" ? "expired" : "connected",
    tokenExpiresAt: a.token_expires_at,
    connectedAt: a.connected_at,
  }));
}

export async function disconnectAccountAction(rawLocale: Locale, id: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(id)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("disconnect_client_account", { _id: id });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

// Stores the Page picked after a Facebook sign-in that found several. The page tokens stay in the
// database: the browser sends only the choice and the Page id.
export async function choosePageAction(
  rawLocale: Locale,
  choiceId: string,
  pageId: string,
): Promise<ActionResult<{ clientId: string }>> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(choiceId) || typeof pageId !== "string" || pageId === "" || pageId.length > 200)
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  // choose_page returns only the new account's id, so the client (and its agency) are read first.
  const { data: choice } = await supabase.rpc("page_choice", { _id: choiceId });
  const clientId = choice?.[0]?.client_id;
  if (!clientId) return { ok: false, error: "invalid_input" };
  const { data: client } = await supabase.from("clients").select("agency_id").eq("id", clientId).maybeSingle();
  const { error } = await supabase.rpc("choose_page", { _id: choiceId, _page_id: pageId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(client ? `/${locale}/app/${client.agency_id}` : `/${locale}/app`, "layout");
  return { ok: true, data: { clientId } };
}
