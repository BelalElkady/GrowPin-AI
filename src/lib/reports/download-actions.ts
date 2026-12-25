"use server";

import { z } from "zod";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getProjectBrandKit } from "@/lib/brand/queries";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { buildBlogDocument } from "@/lib/docx/blog-document";
import { blogDocumentLabels } from "@/lib/docx/labels";
import { buildCalendarFile } from "@/lib/ics/calendar-file";
import { buildDeck } from "@/lib/pptx/deck";
import { deckLabels } from "@/lib/pptx/labels";
import { deckLogo } from "@/lib/pptx/logo";
import { hasArticles, hasPosts } from "@/lib/reports/calendar";
import { parseReportData } from "@/lib/reports/model";
import { listReportVersions, type ReportVersion } from "@/lib/reports/queries";
import { getRunDetail, type RunDetail } from "@/lib/runs/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildCalendarWorkbook } from "@/lib/xlsx/calendar-workbook";
import { workbookLabels } from "@/lib/xlsx/labels";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { reportParts } from "@/lib/runs/departments";

const MESSAGES = { en, ar: ar as typeof en };

const requestSchema = z.object({
  version: z.number().int().min(1).max(10_000),
  appendices: z.boolean(),
  override: z.boolean(),
  format: z.enum(["pptx", "xlsx", "docx", "ics"]),
});

// Keeps a client's name usable as part of a file name on any system.
const safeName = (s: string) =>
  s
    .replace(/[/\\:*?"<>|\p{Cc}]+/gu, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "report";

// Builds a report file on the spot. The database applies the sharing rules and records the download
// before anything is built; the file holds what the client's shared page holds.
export async function downloadReportAction(
  rawLocale: Locale,
  runId: string,
  input: unknown,
): Promise<ActionResult<{ fileName: string; base64: string }>> {
  resolveLocale(rawLocale);
  const parsed = requestSchema.safeParse(input);
  if (!isUuid(runId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const { version, appendices, override, format } = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  let run: RunDetail | null;
  let versions: ReportVersion[];
  try {
    run = await getRunDetail(runId);
    if (!run || !run.result) return { ok: false, error: "not_found" };
    versions = await listReportVersions(run);
  } catch {
    return { ok: false, error: "unknown" };
  }
  const picked = versions.find((v) => v.version === version);
  if (!picked) return { ok: false, error: "invalid_input" };
  const data = parseReportData({ data: picked.data });
  // The spreadsheet and the calendar file are the calendar's posts; a report without them has none to offer.
  if ((format === "xlsx" || format === "ics") && !hasPosts(data?.calendar ?? [])) return { ok: false, error: "invalid_input" };
  // The Word document is a blog calendar's articles.
  if (format === "docx" && !hasArticles(data?.calendar ?? [])) return { ok: false, error: "invalid_input" };

  const { error } = await supabase.rpc("authorize_report_download", {
    _run: runId,
    _version: version,
    _format: format,
    _appendices: appendices,
    _override: override,
  });
  if (error) return { ok: false, error: toErrorCode(error) };

  const language = run.language === "ar" ? "ar" : "en";
  const m = MESSAGES[language];
  const file = (bytes: Uint8Array) => ({
    ok: true as const,
    data: { fileName: `${safeName(run.clientName)}-${run.typeKey}-v${version}.${format}`, base64: Buffer.from(bytes).toString("base64") },
  });
  if (format === "ics")
    return file(
      Buffer.from(
        buildCalendarFile({
          runId,
          language,
          title: `${run.clientName} · ${run.typeName[language]}`,
          items: data!.calendar,
          categories: { engagement: m.reports.posts.engagement, lead_generation: m.reports.posts.leadGeneration },
          now: new Date(),
        }),
        "utf8",
      ),
    );
  if (format === "docx")
    return file(
      await buildBlogDocument({
        language,
        title: `${run.clientName} · ${run.typeName[language]}`,
        narrative: picked.narrative,
        items: data!.calendar,
        labels: blogDocumentLabels(m),
      }),
    );
  if (format === "xlsx")
    return file(
      await buildCalendarWorkbook({
        language,
        title: `${run.clientName} · ${run.typeName[language]}`,
        narrative: picked.narrative,
        items: data!.calendar,
        labels: workbookLabels(m),
      }),
    );
  const kit = await getProjectBrandKit(run.agencyId, run.clientId);
  if (!kit) return { ok: false, error: "brand_kit_missing" };
  let logo = null;
  if (kit.logoLight) {
    const { data: stored } = await supabase.storage.from("brand-logos").download(kit.logoLight);
    if (stored) logo = deckLogo(new Uint8Array(await stored.arrayBuffer()));
  }
  const agents = m.runs.agents as Record<string, string>;
  const bytes = await buildDeck({
    language,
    brand: {
      displayName: kit.displayName,
      primaryColor: kit.primaryColor,
      accentColor: kit.accentColor,
      contactLine: kit.contactLine,
      footerText: kit.footerText,
      logo,
    },
    clientName: run.clientName,
    title: run.typeName[language],
    date: new Intl.DateTimeFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(run.finishedAt ?? run.createdAt),
    ),
    narrative: picked.narrative,
    data,
    appendices: appendices
      ? reportParts(run.steps).map((s) => ({ title: agents[s.agent] ?? s.agent, narrative: s.narrative }))
      : [],
    labels: deckLabels(m),
  });
  return file(bytes);
}
