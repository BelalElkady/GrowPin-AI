"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listActiveRuns, type LiveRun } from "./queries";
import { answersSchema, startRunSchema } from "./validate";

async function session() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

// Starts a run under the user's session (the RPC checks the right to edit the client). The run is
// queued in the database; the worker process picks it up on its next poll.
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
    ...(parsed.data.calendar ? { _options: parsed.data.calendar } : {}),
  });
  if (error || !runId) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { runId } };
}

export async function cancelRunAction(rawLocale: Locale, runId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(runId)) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("cancel_run", { _run: runId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function answerRunAction(rawLocale: Locale, runId: string, answers: unknown): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = answersSchema.safeParse(answers);
  if (!isUuid(runId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  // The run goes back to running; the worker picks it up on its next poll.
  const { error } = await supabase.rpc("answer_run", { _run: runId, _answers: parsed.data });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

// Puts a failed run back in the queue from where it stopped: finished steps are kept, and only the
// steps that failed get new attempts. The database decides who may do this.
export async function retryRunAction(rawLocale: Locale, runId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(runId)) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("retry_run", { _run: runId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

const STEP_KEY = /^(plan|brief:[a-z]+|spec:[a-z0-9_]+|calendar|combine:[a-z]+|consolidate|qa|consolidate_r1|qa_r1)$/;

// Runs a finished run again from one step: that step and everything after it run again, the steps
// before it keep their results. The database decides who may do this and whether it is allowed.
export async function rerunFromAction(rawLocale: Locale, runId: string, stepKey: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(runId) || !STEP_KEY.test(stepKey)) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("rerun_run_from", { _run: runId, _step_key: stepKey });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

// What the "running now" card asks for every few seconds. Read only; RLS decides what is visible.
export async function getActiveRunsAction(agencyId: string): Promise<ActionResult<{ runs: LiveRun[] }>> {
  if (!isUuid(agencyId)) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  try {
    return { ok: true, data: { runs: await listActiveRuns(agencyId) } };
  } catch {
    return { ok: false, error: "unknown" };
  }
}
