"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ClientInput, clientInputSchema, websiteOrNull } from "@/lib/clients/schema";
import { type ActionResult, type ErrorCode, toErrorCode } from "@/lib/errors";
import { saveClientInputsAction } from "@/lib/knowledge/actions";
import type { FactChange } from "@/lib/knowledge/drafts";
import type { FactRow } from "@/lib/knowledge/gaps";
import { COUNTRY_CODES } from "@/lib/knowledge/values";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSetupStep, missingRequired, setupHref, type SetupStep, STEP_FIELDS, stepNumber } from "./setup";

// The first step: makes the project and opens the second one.
export async function createProjectAction(
  rawLocale: Locale,
  agencyId: string,
  input: ClientInput & { country: string },
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = clientInputSchema.safeParse(input);
  if (!isUuid(agencyId) || !parsed.success || !(COUNTRY_CODES as readonly string[]).includes(input.country))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const website = websiteOrNull(parsed.data.website);
  const { data: id, error } = await supabase.rpc("create_project", {
    _agency: agencyId,
    _name: parsed.data.name,
    ...(website ? { _website: website } : {}),
  });
  if (error || !id) return { ok: false, error: toErrorCode(error) };
  // If this fails the project is still there, and the review step asks for the country again.
  await supabase.rpc("set_client_fact", { _client: id, _field: "country", _value: input.country, _source: "client_provided" });
  revalidatePath(`/${locale}/app/${agencyId}`, "layout");
  redirect(`/${locale}${setupHref(agencyId, id, "business")}`);
}

// Saves one step's answers and opens the next step. Nothing opens while an answer was refused or a
// required one is missing.
export async function saveSetupStepAction(
  rawLocale: Locale,
  clientId: string,
  step: SetupStep,
  input: { details: ClientInput | null; facts: FactChange[] },
): Promise<ActionResult<{ errors: Record<string, ErrorCode> }>> {
  const locale = resolveLocale(rawLocale);
  if (
    !isUuid(clientId) ||
    !isSetupStep(step) ||
    step === "review" ||
    !Array.isArray(input?.facts) ||
    !input.facts.every((f) => STEP_FIELDS[step].includes(f?.field))
  )
    return { ok: false, error: "invalid_input" };
  if (input.details || input.facts.length > 0) {
    const saved = await saveClientInputsAction(locale, clientId, input);
    if (!saved.ok || Object.keys(saved.data.errors).length > 0) return saved;
  }
  const supabase = await createSupabaseServerClient();
  const { data: facts } = await supabase.from("client_facts").select("field, value, source").eq("client_id", clientId);
  const missing = missingRequired((facts ?? []) as FactRow[], step);
  if (missing.length > 0) return { ok: true, data: { errors: Object.fromEntries(missing.map((k) => [k, "invalid_input" as const])) } };
  const { error } = await supabase.rpc("save_setup_step", { _client: clientId, _step: stepNumber(step) + 1 });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { errors: {} } };
}

export async function saveTeamAction(rawLocale: Locale, clientId: string, team: string[]): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId) || !Array.isArray(team) || team.length > 20 || !team.every((k) => typeof k === "string"))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_project_team", { _client: clientId, _team: team });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function finishSetupAction(rawLocale: Locale, clientId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("complete_project_setup", { _client: clientId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
