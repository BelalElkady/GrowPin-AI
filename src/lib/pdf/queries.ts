import { isUuid } from "@/lib/agency/queries";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PdfExportRow = {
  id: string;
  version: number;
  includeAppendices: boolean;
  status: "queued" | "running" | "ready" | "failed";
  error: string | null;
  sizeBytes: number | null;
  createdAt: string;
};

export const ACTIVE_EXPORT = ["queued", "running"] as const;

// Visible only to people who may edit the client.
export async function listPdfExports(runId: string): Promise<PdfExportRow[]> {
  if (!isUuid(runId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("pdf_exports")
    .select("id, version, include_appendices, status, error, size_bytes, created_at")
    .eq("run_id", runId)
    .order("created_at", { ascending: false })
    .limit(20));
  return (data ?? []).map((e) => ({
    id: e.id,
    version: e.version,
    includeAppendices: e.include_appendices,
    status: (["queued", "running", "ready", "failed"].includes(e.status) ? e.status : "failed") as PdfExportRow["status"],
    error: e.error,
    sizeBytes: e.size_bytes,
    createdAt: e.created_at,
  }));
}
