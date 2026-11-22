"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { completeWait, dispatchRun } from "@/lib/jobs/dispatch";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { answersSchema, startRunSchema } from "./validate";

async function session() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

// Starts a run under the user's session (the RPC checks the right to edit the client), then
// hands it to the worker. If the worker cannot take it, the run is cancelled at once rather than
// left queued with nobody to pick it up.
export async function startRunAction(
  rawLocale: Locale,
  clientId: string,
  input: unknown,
): Promise<ActionResult<{ runId: string }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = startRunSchema.safeParse(input);
  if (!isUuid(clientId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { data: runId, error } = await supabase.rpc("start_run", {
    _client: clientId,
    _type: parsed.data.typeKey,
    _language: parsed.data.language,
    _brief: parsed.data.brief,
    _requested: parsed.data.requested,
  });
  if (error || !runId) return { ok: false, error: toErrorCode(error) };
  const { data: client } = await supabase.from("clients").select("agency_id").eq("id", clientId).maybeSingle();
  const sent = client ? await dispatchRun(runId, client.agency_id) : { ok: false as const, error: "dispatch_failed" as const };
  revalidatePath(`/${locale}/app`, "layout");
  if (!sent.ok) {
    console.error("run dispatch failed", sent.error);
    await supabase.rpc("cancel_run", { _run: runId });
    return { ok: false, error: "jobs_unavailable" };
  }
  return { ok: true, data: { runId } };
}

export async function cancelRunAction(rawLocale: Locale, runId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(runId)) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { data: token, error } = await supabase.rpc("cancel_run", { _run: runId });
  if (error) return { ok: false, error: toErrorCode(error) };
  // A run waiting for answers is woken so its job ends now rather than at the wait's timeout.
  if (token) await completeWait(token);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function answerRunAction(rawLocale: Locale, runId: string, answers: unknown): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = answersSchema.safeParse(answers);
  if (!isUuid(runId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { data: token, error } = await supabase.rpc("answer_run", { _run: runId, _answers: parsed.data });
  if (error) return { ok: false, error: toErrorCode(error) };
  if (token) {
    const sent = await completeWait(token);
    if (!sent.ok) console.error("answer hand-off failed", sent.error);
  }
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
