"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { getRunDetail } from "@/lib/runs/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { applyEdits, reportEditsSchema } from "./edit";
import { emptyReport, parseReportData } from "./model";
import { listReportVersions, type ReportVersion } from "./queries";

// Saves an edited report as a new version. The browser sends only the editable fields; the
// origin tags are worked out here from the version being edited, so a tampered request cannot
// present a changed number as client data. The database re-checks the right to edit and that
// nobody saved in between.
export async function saveReportEditsAction(
  rawLocale: Locale,
  runId: string,
  baseVersion: number,
  input: unknown,
): Promise<ActionResult<{ version: number }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = reportEditsSchema.safeParse(input);
  if (
    !isUuid(runId) ||
    !Number.isInteger(baseVersion) ||
    baseVersion < 1 ||
    !parsed.success
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };

  let versions: ReportVersion[];
  try {
    const run = await getRunDetail(runId);
    if (!run) return { ok: false, error: "not_found" };
    versions = await listReportVersions(run);
  } catch {
    // The editor keeps what was typed, so it can be saved again.
    return { ok: false, error: "unknown" };
  }
  const latest = versions[versions.length - 1];
  if (latest.version !== baseVersion)
    return { ok: false, error: "report_conflict" };
  const base = parseReportData({ data: latest.data }) ?? emptyReport();
  const applied = applyEdits(base, parsed.data);
  if (!applied.ok) return { ok: false, error: "invalid_input" };

  const { data: version, error } = await supabase.rpc("save_report_version", {
    _run: runId,
    _base: baseVersion,
    _narrative: parsed.data.narrative,
    _data: applied.data,
  });
  if (error || version == null) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { version } };
}

// Shows or hides the account check on the shared page of a run. The database checks the right to edit the
// client and writes the audit event.
export async function setAccountCheckVisibilityAction(rawLocale: Locale, runId: string, visible: boolean): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(runId) || typeof visible !== "boolean") return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("set_account_check_visibility", { _run: runId, _visible: visible });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
