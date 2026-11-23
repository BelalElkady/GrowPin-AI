"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  version: z.number().int().min(1).max(10_000),
  appendices: z.boolean(),
  override: z.boolean(),
});

// Queues a PDF; the worker renders it. The database applies the sharing rules (QA, brand kit).
export async function requestPdfExportAction(rawLocale: Locale, runId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = requestSchema.safeParse(input);
  if (!isUuid(runId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data: id, error } = await supabase.rpc("request_pdf_export", {
    _run: runId,
    _version: parsed.data.version,
    _appendices: parsed.data.appendices,
    _override: parsed.data.override,
  });
  if (error || !id) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { id } };
}

// A one-minute download address for a finished PDF. Storage decides who may read the file
// (people who can edit the client), so a guessed export id gets nothing.
export async function pdfDownloadUrlAction(exportId: string): Promise<ActionResult<{ url: string }>> {
  if (!isUuid(exportId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data: row } = await supabase.from("pdf_exports").select("storage_path, status").eq("id", exportId).maybeSingle();
  if (!row || row.status !== "ready" || !row.storage_path) return { ok: false, error: "not_found" };
  const { data, error } = await supabase.storage.from("report-pdfs").createSignedUrl(row.storage_path, 60, { download: "report.pdf" });
  if (error || !data) return { ok: false, error: "not_found" };
  return { ok: true, data: { url: data.signedUrl } };
}
