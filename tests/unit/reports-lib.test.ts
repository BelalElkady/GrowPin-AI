import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import {
  barPercents,
  calendarMonths,
  donutArcs,
  ganttBar,
  lineRuns,
  linePoints,
  monthGrid,
  sharePercents,
  weekCount,
} from "@/lib/reports/geometry";
import { parseInline, parseMarkdown } from "@/lib/reports/markdown";
import { hasVisuals, originCounts, parseReportData, sourcesUsed, splitMetrics } from "@/lib/reports/model";

const fake = () => cannedOutput("consolidator") as { narrative: string; data: unknown };

describe("parseReportData", () => {
  it("reads a valid spec", () => {
    const d = parseReportData(fake());
    expect(d?.metrics).toHaveLength(6);
    expect(hasVisuals(d!)).toBe(true);
  });

  it("reads the spec inside the consolidator's saved answer, as the worker stores it", () => {
    const answer = fake();
    expect(parseReportData({ data: answer })?.metrics).toHaveLength(6);
    expect(parseReportData({ data: answer.data })?.metrics).toHaveLength(6);
  });

  it("returns null for a missing or malformed spec instead of drawing it", () => {
    expect(parseReportData(null)).toBeNull();
    expect(parseReportData({})).toBeNull();
    expect(parseReportData({ data: { metrics: [{ label: "x", origin: "invented" }] } })).toBeNull();
  });

  it("a spec with nothing to draw has no visuals", () => {
    expect(hasVisuals(parseReportData({ data: {} })!)).toBe(false);
  });

  it("splits at most six tiles and keeps the rest", () => {
    const d = parseReportData(fake())!;
    const many = [...d.metrics, ...d.metrics];
    const { tiles, rest } = splitMetrics(many);
    expect(tiles).toHaveLength(6);
    expect(rest).toHaveLength(6);
  });

  it("takes a connected system as a figure's source", () => {
    const raw = structuredClone(fake()) as { narrative: string; data: { metrics: { source: unknown }[] } };
    raw.data.metrics[0].source = { kind: "system", ref: "HubSpot, 2026-12-24" };
    expect(sourcesUsed(parseReportData(raw)!)).toContainEqual({ kind: "system", ref: "HubSpot, 2026-12-24" });
  });

  it("lists distinct sources and counts origins", () => {
    const d = parseReportData(fake())!;
    expect(sourcesUsed(d)).toEqual([{ kind: "profile", ref: "goals" }]);
    expect(originCounts(d)).toEqual({ client_data: 1, target: 2, assumption: 2, benchmark: 0, unknown: 1, edited: 0 });
  });
});

describe("chart geometry", () => {
  it("scales bars to the largest value and treats missing or negative as zero", () => {
    expect(barPercents([50, 100, null, -5])).toEqual([50, 100, 0, 0]);
    expect(barPercents([null, 0])).toEqual([0, 0]);
  });

  it("computes shares that sum to about 100", () => {
    expect(sharePercents([1, 1, 2])).toEqual([25, 25, 50]);
    expect(sharePercents([0, null])).toEqual([0, 0]);
  });

  it("lays donut arcs end to end", () => {
    const arcs = donutArcs([1, 3], 100);
    expect(arcs[0]).toEqual({ dash: 25, gap: 75, offset: -0 });
    expect(arcs[1]).toEqual({ dash: 75, gap: 25, offset: -25 });
  });

  it("mirrors a line in right-to-left and breaks it at missing values", () => {
    const ltr = linePoints([0, 10, null, 5], 100, 50, 10, false);
    expect(ltr[0]).toEqual({ x: 0, y: 50 });
    expect(ltr[1].y).toBe(0);
    expect(ltr[2].y).toBeNull();
    expect(linePoints([0, 10], 100, 50, 10, true)[0].x).toBe(100);
    expect(lineRuns(ltr)).toHaveLength(2);
  });

  it("keeps roadmap bars inside the grid", () => {
    expect(ganttBar(3, 12, 12)).toEqual({ start: 3, span: 10 });
    expect(ganttBar(0, 99, 12)).toEqual({ start: 1, span: 12 });
    expect(ganttBar(20, 25, 12)).toEqual({ start: 12, span: 1 });
    expect(weekCount([{ end_week: 2 }])).toBe(4);
    expect(weekCount([{ end_week: 13 }])).toBe(13);
  });

  it("builds a month grid starting on Sunday", () => {
    const rows = monthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
    expect(rows[0].slice(0, 3)).toEqual([null, null, 1]);
    expect(rows.flat().filter((d) => d != null)).toHaveLength(31);
    expect(rows.every((r) => r.length === 7)).toBe(true);
  });

  it("lists the months that have calendar items", () => {
    expect(calendarMonths(["2026-12-03", "2026-11-30", "2026-12-20", "bad"])).toEqual(["2026-11", "2026-12"]);
  });
});

describe("markdown reader", () => {
  it("reads headings, paragraphs and lists", () => {
    const blocks = parseMarkdown("# Title\n\nOne\ntwo\n\n- a\n- b\n\n1. x\n2. y\n");
    expect(blocks).toEqual([
      { type: "heading", level: 1, text: "Title" },
      { type: "paragraph", text: "One two" },
      { type: "list", ordered: false, items: ["a", "b"] },
      { type: "list", ordered: true, items: ["x", "y"] },
    ]);
  });

  it("never turns markup into HTML: tags stay as text", () => {
    const blocks = parseMarkdown("<script>alert(1)</script>");
    expect(blocks).toEqual([{ type: "paragraph", text: "<script>alert(1)</script>" }]);
  });

  it("caps heading depth and handles bold", () => {
    expect(parseMarkdown("###### deep")[0]).toMatchObject({ level: 3 });
    expect(parseInline("a **b** c")).toEqual([
      { text: "a ", bold: false },
      { text: "b", bold: true },
      { text: " c", bold: false },
    ]);
    expect(parseInline("a ** b")).toEqual([{ text: "a ** b", bold: false }]);
  });
});

describe("markdown tables", () => {
  it("reads a table with a header and rows, padding short rows", () => {
    const md = "Intro\n\n| Channel | Budget |\n|---|---|\n| Search | 40% |\n| Social |\n\nAfter";
    const blocks = parseMarkdown(md);
    expect(blocks).toEqual([
      { type: "paragraph", text: "Intro" },
      { type: "table", header: ["Channel", "Budget"], rows: [["Search", "40%"], ["Social", ""]] },
      { type: "paragraph", text: "After" },
    ]);
  });
  it("a line with a pipe but no rule row is ordinary text", () => {
    expect(parseMarkdown("| not a table |")).toEqual([{ type: "paragraph", text: "| not a table |" }]);
  });
});
