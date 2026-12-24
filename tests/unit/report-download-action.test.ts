import { beforeEach, describe, expect, it, vi } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";

const rpc = vi.fn();
const logoDownload = vi.fn();
const getRunDetail = vi.fn();
const buildDeck = vi.fn();
const buildCalendarWorkbook = vi.fn();
const buildBlogDocument = vi.fn();
const buildCalendarFile = vi.fn();
let reportData: unknown;
let user: { id: string } | null = { id: "u1" };
let kit: Record<string, unknown> | null = null;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
    storage: { from: () => ({ download: logoDownload }) },
  }),
}));
vi.mock("@/lib/runs/queries", () => ({ getRunDetail: (id: string) => getRunDetail(id) }));
vi.mock("@/lib/reports/queries", () => ({
  listReportVersions: async () => [{ version: 1, narrative: "Original text", data: reportData ?? cannedOutput("consolidator"), createdAt: "2026-12-01T00:00:00Z" }],
}));
vi.mock("@/lib/brand/queries", () => ({ getProjectBrandKit: async (agency: string, client: string) => (agency === "a1" && client === "c1" ? kit : null) }));
vi.mock("@/lib/pptx/deck", () => ({ buildDeck: (i: unknown) => buildDeck(i) }));
vi.mock("@/lib/xlsx/calendar-workbook", () => ({ buildCalendarWorkbook: (i: unknown) => buildCalendarWorkbook(i) }));
vi.mock("@/lib/docx/blog-document", () => ({ buildBlogDocument: (i: unknown) => buildBlogDocument(i) }));
vi.mock("@/lib/ics/calendar-file", () => ({ buildCalendarFile: (i: unknown) => buildCalendarFile(i) }));

import { downloadReportAction } from "@/lib/reports/download-actions";
import ar from "../../messages/ar.json";

const RUN = "11111111-1111-4111-8111-111111111111";
const input = { version: 1, appendices: true, override: false, format: "pptx" as const };

beforeEach(() => {
  user = { id: "u1" };
  reportData = undefined;
  buildCalendarWorkbook.mockReset().mockResolvedValue(new Uint8Array([80, 75]));
  buildBlogDocument.mockReset().mockResolvedValue(new Uint8Array([80, 75]));
  buildCalendarFile.mockReset().mockReturnValue("BEGIN:VCALENDAR\r\nSUMMARY:تقويم\r\nEND:VCALENDAR\r\n");
  kit = { displayName: "Nile Digital", primaryColor: "#112233", accentColor: "#ffaa00", contactLine: "", footerText: "", logoLight: null, logoDark: null };
  rpc.mockReset().mockResolvedValue({ error: null });
  logoDownload.mockReset();
  buildDeck.mockReset().mockResolvedValue(new Uint8Array([80, 75]));
  getRunDetail.mockReset().mockResolvedValue({
    id: RUN,
    agencyId: "a1",
    clientId: "c1",
    clientName: "Nile/Dental",
    typeKey: "content_calendar",
    typeName: { en: "Content calendar", ar: "تقويم المحتوى" },
    language: "ar",
    createdAt: "2026-12-01T00:00:00Z",
    finishedAt: "2026-12-02T10:00:00Z",
    result: { narrative: "Original text" },
    steps: [
      { stepKey: "spec:paid_media", status: "completed", narrative: "Detail" },
      { stepKey: "spec:seo", status: "failed", narrative: null },
      { stepKey: "qa", status: "completed", narrative: "internal" },
    ],
  });
});

describe("downloadReportAction", () => {
  it("builds the deck in the report's language after the database allows it", async () => {
    const res = await downloadReportAction("en", RUN, input);
    expect(res).toEqual({ ok: true, data: { fileName: "Nile-Dental-content_calendar-v1.pptx", base64: "UEs=" } });
    expect(rpc).toHaveBeenCalledWith("authorize_report_download", { _run: RUN, _version: 1, _format: "pptx", _appendices: true, _override: false });
    const deck = buildDeck.mock.calls[0][0];
    expect(deck.language).toBe("ar");
    expect(deck.title).toBe("تقويم المحتوى");
    expect(deck.narrative).toBe("Original text");
    // Only finished specialist sections, never the QA step.
    expect(deck.appendices.map((a: { narrative: string }) => a.narrative)).toEqual(["Detail"]);
    expect(deck.appendices[0].title).not.toBe("paid_media");
  });

  it("builds the calendar spreadsheet from the written posts, with no brand kit", async () => {
    kit = null;
    const calendar = [{ date: "2027-01-03", channel: "Instagram", format: "Reel", topic: "Idea", caption_social_en: "Caption" }];
    reportData = { narrative: "n", data: { metrics: [], charts: [], roadmap: [], calendar, risks: [], assumptions: [], data_gaps: [] } };
    const res = await downloadReportAction("en", RUN, { ...input, format: "xlsx" });
    expect(res).toEqual({ ok: true, data: { fileName: "Nile-Dental-content_calendar-v1.xlsx", base64: "UEs=" } });
    expect(rpc).toHaveBeenCalledWith("authorize_report_download", expect.objectContaining({ _format: "xlsx" }));
    expect(buildCalendarWorkbook.mock.calls[0][0]).toMatchObject({ language: "ar", title: "Nile/Dental · تقويم المحتوى", narrative: "Original text" });
    expect(buildDeck).not.toHaveBeenCalled();
  });

  const saved = (calendar: object[]) => ({ narrative: "n", data: { metrics: [], charts: [], roadmap: [], calendar, risks: [], assumptions: [], data_gaps: [] } });
  const planned = { date: "2027-01-03", channel: "Blog", format: "Guide", topic: "Idea" };

  it("builds a Word file for a blog calendar", async () => {
    reportData = saved([{ ...planned, channel_key: "blog", title_en: "A guide", body_en: "Text" }]);
    const res = await downloadReportAction("en", RUN, { ...input, format: "docx" });
    expect(res).toEqual({ ok: true, data: { fileName: "Nile-Dental-content_calendar-v1.docx", base64: "UEs=" } });
    expect(rpc).toHaveBeenCalledWith("authorize_report_download", expect.objectContaining({ _format: "docx" }));
    expect(buildBlogDocument.mock.calls[0][0]).toMatchObject({ language: "ar", title: "Nile/Dental · تقويم المحتوى", narrative: "Original text" });
    expect(buildDeck).not.toHaveBeenCalled();
  });

  it("refuses a Word file for a social calendar", async () => {
    reportData = saved([{ ...planned, channel: "Instagram", channel_key: "instagram", caption_en: "Caption" }]);
    expect(await downloadReportAction("en", RUN, { ...input, format: "docx" })).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("offers no spreadsheet, and records no download, for a report without written posts", async () => {
    expect(await downloadReportAction("en", RUN, { ...input, format: "xlsx" })).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("builds the calendar file from the written posts, in the report's language", async () => {
    kit = null;
    const calendar = [{ date: "2027-01-03", channel: "Instagram", format: "Reel", topic: "Idea", caption_social_en: "Caption" }];
    reportData = saved(calendar);
    const res = await downloadReportAction("en", RUN, { ...input, format: "ics" });
    expect(res).toEqual({ ok: true, data: { fileName: "Nile-Dental-content_calendar-v1.ics", base64: expect.any(String) } });
    // The file's text travels as UTF-8, so Arabic reaches the calendar intact.
    expect(Buffer.from((res as { data: { base64: string } }).data.base64, "base64").toString("utf8")).toBe("BEGIN:VCALENDAR\r\nSUMMARY:تقويم\r\nEND:VCALENDAR\r\n");
    expect(rpc).toHaveBeenCalledWith("authorize_report_download", { _run: RUN, _version: 1, _format: "ics", _appendices: true, _override: false });
    expect(buildCalendarFile.mock.calls[0][0]).toMatchObject({
      runId: RUN,
      language: "ar",
      title: "Nile/Dental · تقويم المحتوى",
      items: calendar,
      categories: { engagement: ar.reports.posts.engagement, lead_generation: ar.reports.posts.leadGeneration },
    });
    expect(buildCalendarFile.mock.calls[0][0].now).toBeInstanceOf(Date);
    expect(buildDeck).not.toHaveBeenCalled();
    expect(buildCalendarWorkbook).not.toHaveBeenCalled();
  });

  it("offers a calendar file for a blog calendar too", async () => {
    reportData = saved([{ ...planned, channel_key: "blog", title_en: "A guide", body_en: "Text" }]);
    expect((await downloadReportAction("en", RUN, { ...input, format: "ics" })).ok).toBe(true);
  });

  it("offers no calendar file, and records no download, for a report without written posts", async () => {
    expect(await downloadReportAction("en", RUN, { ...input, format: "ics" })).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("builds no calendar file when the database refuses it", async () => {
    reportData = saved([{ ...planned, channel: "Instagram", channel_key: "instagram", caption_en: "Caption" }]);
    rpc.mockResolvedValue({ error: { message: "GP:share_needs_override" } });
    expect(await downloadReportAction("en", RUN, { ...input, format: "ics" })).toEqual({ ok: false, error: "share_needs_override" });
    expect(buildCalendarFile).not.toHaveBeenCalled();
  });

  it("returns the database's refusal and builds nothing", async () => {
    rpc.mockResolvedValue({ error: { message: "GP:share_needs_override" } });
    expect(await downloadReportAction("en", RUN, input)).toEqual({ ok: false, error: "share_needs_override" });
    expect(buildDeck).not.toHaveBeenCalled();
  });

  it("asks nothing of the database for a bad request, a missing version or a signed-out caller", async () => {
    expect(await downloadReportAction("en", "nope", input)).toEqual({ ok: false, error: "invalid_input" });
    expect(await downloadReportAction("en", RUN, { ...input, format: "docx" })).toEqual({ ok: false, error: "invalid_input" });
    expect(await downloadReportAction("en", RUN, { ...input, version: 9 })).toEqual({ ok: false, error: "invalid_input" });
    user = null;
    expect(await downloadReportAction("en", RUN, input)).toEqual({ ok: false, error: "not_authenticated" });
    expect(rpc).not.toHaveBeenCalled();
  });
});
