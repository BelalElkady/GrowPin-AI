import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { RunDetail } from "@/lib/runs/queries";

// Version 1 is the agent's report, kept on the run; every agency edit adds a row to
// report_versions (2, 3, ...). Reads go through RLS like the run itself.

export type ReportVersion = {
  version: number;
  narrative: string;
  // The saved spec as stored: the consolidator's answer for version 1, the edited spec after that.
  data: unknown;
  createdAt: string;
};

export async function listReportVersions(
  run: RunDetail,
): Promise<ReportVersion[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("report_versions")
    .select("version, narrative, data, created_at")
    .eq("run_id", run.id)
    .order("version", { ascending: true }));
  const original: ReportVersion = {
    version: 1,
    narrative: run.result?.narrative ?? "",
    data: run.result?.data ?? null,
    createdAt: run.finishedAt ?? run.createdAt,
  };
  return [
    original,
    ...(data ?? []).map((v) => ({
      version: v.version,
      narrative: v.narrative,
      data: v.data,
      createdAt: v.created_at,
    })),
  ];
}

// ?v=3 picks a version; anything else, or a version that does not exist, shows the latest.
export function pickVersion(
  versions: ReportVersion[],
  raw: string | string[] | undefined,
): ReportVersion {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return versions.find((v) => v.version === n) ?? versions[versions.length - 1];
}
