// A report as an editable PowerPoint deck: what the client reads on the shared page (spec 7.7),
// in the agency's brand, with native charts and tables. Nothing here calls a model or the network.
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { markNumbers } from "@/lib/i18n/numbers";
import { activityCosts, knownValue, type ActivityFigure } from "@/lib/reports/budget";
import { dedupeCharts, normalizeChart, sortActivities, sortRoadmap } from "@/lib/reports/chart-shape";
import { hasPosts, type CalendarEntry } from "@/lib/reports/calendar";
import { entryParts } from "@/lib/reports/channels";
import { parseInline, parseMarkdown, type MdBlock } from "@/lib/reports/markdown";
import { clientOrigin, splitMetrics, type ReportChart, type ReportData, type ReportMetric } from "@/lib/reports/model";
import { partLabel } from "@/lib/reports/part-labels";
import type { DeckLabels } from "./labels";

export type DeckLogo = { data: string; width: number; height: number };
export type DeckInput = {
  language: "en" | "ar";
  brand: {
    displayName: string;
    primaryColor: string;
    accentColor: string;
    contactLine: string;
    footerText: string;
    logo: DeckLogo | null;
  };
  clientName: string;
  title: string;
  date: string;
  narrative: string;
  data: ReportData | null;
  appendices: { title: string; narrative: string }[];
  labels: DeckLabels;
};

// A 16:9 slide, in inches.
const W = 13.333;
const MARGIN = 0.6;
const BODY_W = W - MARGIN * 2;
const BODY_Y = 1.45;
const BODY_H = 5.25;
const MASTER = "REPORT";
const INK = "111827";
const MUTED = "6B7280";
const PANEL = "F3F4F6";
const RULE = "D1D5DB";

// Lines of 16 pt text a body area holds, and how many characters fit on one.
const LINES_PER_SLIDE = 14;
const CHARS_PER_LINE = 100;
const ROWS_PER_SLIDE = 10;
// An activity takes two or three lines of its table.
const ACTIVITIES_PER_SLIDE = 6;
const TILES_PER_ROW = 4;

const hex = (c: string) => c.replace("#", "").toUpperCase();
const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => String(values[key] ?? all));
const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

type Cell = string;
type Paragraph = { text: string; kind: "text" | "heading" | "bullet" | "number" };

function writer(input: DeckInput) {
  const rtl = input.language === "ar";
  const L = input.labels;
  const primary = hex(input.brand.primaryColor);
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.rtlMode = rtl;
  // The file's properties name the agency; nothing else is branded.
  pptx.author = input.brand.displayName;
  pptx.company = input.brand.displayName;
  pptx.title = `${input.clientName} · ${input.title}`;
  pptx.subject = input.title;

  const font = rtl ? "Arial" : "Calibri";
  const base = { fontFace: font, color: INK, rtlMode: rtl, align: (rtl ? "right" : "left") as "right" | "left", lang: rtl ? "ar-EG" : "en-US" };
  const t = (s: string) => markNumbers(s);
  // Mirrors a left offset for Arabic.
  const at = (x: number, w: number) => (rtl ? W - x - w : x);

  const footer = [input.brand.footerText, input.brand.contactLine].filter(Boolean).join("  ·  ");
  pptx.defineSlideMaster({
    title: MASTER,
    background: { color: "FFFFFF" },
    objects: [
      { rect: { x: 0, y: 0, w: W, h: 0.14, fill: { color: primary } } },
      ...(footer ? [{ text: { text: t(footer), options: { ...base, x: MARGIN, y: 6.92, w: BODY_W, h: 0.35, fontSize: 10, color: MUTED } } }] : []),
    ],
  });

  function slide(title: string) {
    const s = pptx.addSlide({ masterName: MASTER });
    s.addText(t(title), { ...base, x: MARGIN, y: 0.4, w: BODY_W, h: 0.8, fontSize: 28, bold: true });
    return s;
  }

  function cover() {
    const s = pptx.addSlide();
    s.background = { color: "FFFFFF" };
    s.addShape("rect", { x: rtl ? W - 0.45 : 0, y: 0, w: 0.45, h: 7.5, fill: { color: primary }, line: { color: primary } });
    const logo = input.brand.logo;
    if (logo) {
      const h = 0.9;
      const w = Math.min(4, (logo.width / logo.height) * h);
      s.addImage({ data: logo.data, x: at(1.1, w), y: 0.8, w, h: (logo.height / logo.width) * w });
    }
    const line = (text: string, y: number, h: number, extra: object) =>
      s.addText(t(text), { ...base, x: at(1.1, 11), y, w: 11, h, ...extra });
    line(input.clientName, 2.5, 1.1, { fontSize: 44, bold: true });
    line(input.title, 3.65, 0.8, { fontSize: 26, color: MUTED });
    line(input.date, 4.5, 0.5, { fontSize: 16, color: MUTED });
    line(input.brand.displayName, 5.9, 0.5, { fontSize: 18, bold: true });
    const contact = [input.brand.contactLine, input.brand.footerText].filter(Boolean).join("  ·  ");
    if (contact) line(contact, 6.4, 0.4, { fontSize: 12, color: MUTED });
  }

  // A table with a shaded header, split over slides. In Arabic the columns run from the right.
  function table(title: string, header: Cell[], rows: Cell[][], widths: number[], perSlide = ROWS_PER_SLIDE) {
    const order = <T>(r: T[]) => (rtl ? [...r].reverse() : r);
    chunk(rows, perSlide).forEach((page, i) => {
      const s = slide(i === 0 ? title : `${title} ${L.continued}`);
      const head = order(header).map((c) => ({ text: t(c), options: { ...base, bold: true, fill: { color: PANEL } } }));
      const body = page.map((r) => order(r).map((c) => ({ text: t(c), options: { ...base } })));
      s.addTable([head, ...body], {
        x: MARGIN,
        y: BODY_Y,
        w: BODY_W,
        colW: order(widths).map((w) => w * BODY_W),
        fontSize: 12,
        valign: "middle",
        border: { type: "solid", color: RULE, pt: 0.75 },
        autoPage: false,
      });
    });
  }

  const value = (m: Pick<ReportMetric, "value" | "unit">) =>
    m.value == null ? "—" : `${m.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}${m.unit ? ` ${m.unit}` : ""}`;
  const origin = (o: ReportMetric["origin"]) => L.origin[clientOrigin(o)];
  const why = (m: ReportMetric) => (m.origin === "unknown" && m.needs ? fill(L.needs, { what: m.needs }) : (m.rationale ?? ""));

  function tiles(metrics: ReportMetric[]) {
    if (!metrics.length) return;
    const s = slide(L.headline);
    const gap = 0.25;
    // One tall row up to four figures, two rows of three above that.
    const two = metrics.length > TILES_PER_ROW;
    const across = two ? Math.ceil(metrics.length / 2) : metrics.length;
    const w = (BODY_W - gap * (across - 1)) / across;
    metrics.forEach((m, i) => {
      const x = at(MARGIN + (i % across) * (w + gap), w);
      const top = two ? BODY_Y + Math.floor(i / across) * 2.7 : 1.8;
      s.addShape("rect", { x, y: top, w, h: two ? 2.5 : 4.2, fill: { color: PANEL }, line: { color: PANEL } });
      s.addShape("rect", { x, y: top, w, h: 0.09, fill: { color: primary }, line: { color: primary } });
      const line = (text: string, y: number, h: number, extra: object) =>
        s.addText(t(text), { ...base, x: x + 0.1, y, w: w - 0.2, h, valign: "top", fit: "shrink", ...extra });
      const label = m.period ? `${m.label} · ${m.period}` : m.label;
      if (two) {
        line(label, top + 0.15, 0.45, { fontSize: 13, color: MUTED });
        line(value(m), top + 0.6, 0.65, { fontSize: 28, bold: true });
        line(origin(m.origin), top + 1.25, 0.3, { fontSize: 11, bold: true });
        line(why(m), top + 1.55, 0.85, { fontSize: 11, color: MUTED });
      } else {
        line(label, 2.1, 0.8, { fontSize: 14, color: MUTED });
        line(value(m), 2.95, 0.9, { fontSize: 32, bold: true });
        line(origin(m.origin), 3.9, 0.35, { fontSize: 12, bold: true });
        line(why(m), 4.35, 1.5, { fontSize: 12, color: MUTED });
      }
    });
  }

  function chart(raw: ReportChart) {
    const c = normalizeChart(raw);
    if (!c.series.length) return;
    const labels = c.series[0].points.map((p) => p.label);
    if (!labels.length) return;
    const legend = c.series.map((s) => (c.series.length > 1 ? `${s.name}: ${origin(s.origin)}` : origin(s.origin))).join("  ·  ");
    const asTable = () => {
      const rows = labels.map((label, i) => [
        label,
        ...c.series.map((s) => {
          const v = s.points[i]?.value;
          return v == null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
        }),
      ]);
      const first = c.series.length > 3 ? 0.25 : 0.4;
      table(
        c.title,
        ["", ...c.series.map((s) => `${s.name} (${origin(s.origin)})`)],
        rows,
        [first, ...c.series.map(() => (1 - first) / c.series.length)],
      );
    };
    // A native chart has no way to say "unknown": it would draw the gap as nothing or as zero.
    if (c.type === "table" || c.series.some((s) => labels.some((_, i) => s.points[i]?.value == null))) return asTable();

    const s = slide(c.title);
    const series = c.series.map((x) => ({
      name: x.name,
      labels: labels.map(t),
      values: labels.map((_, i) => x.points[i]!.value as number),
    }));
    // The library writes any axis orientation but types only the default one.
    const axis = (reversed: boolean) => (reversed ? "maxMin" : "minMax") as "minMax";
    const colors = [primary, hex(input.brand.accentColor), "2563EB", "059669", "DB2777", "7C3AED"];
    const common = {
      x: MARGIN,
      y: BODY_Y,
      w: BODY_W,
      h: BODY_H - 0.35,
      chartColors: colors,
      showLegend: c.series.length > 1,
      legendPos: "b" as const,
      showValue: labels.length * series.length <= 12,
      dataLabelFontSize: 11,
      catAxisLabelFontSize: 12,
      valAxisLabelFontSize: 11,
      catAxisLabelFontFace: font,
      legendFontFace: font,
      valGridLine: { color: RULE, size: 0.75 },
    };
    if (c.type === "donut")
      s.addChart("doughnut", [series[0]], { ...common, holeSize: 55, showLegend: true, legendPos: rtl ? "l" : "r", showValue: false, showPercent: true, dataLabelColor: "FFFFFF" });
    else if (c.type === "line")
      s.addChart("line", series, { ...common, lineSize: 2.5, catAxisOrientation: axis(rtl) });
    else if (c.type === "funnel" || c.type === "stacked_bar")
      // Horizontal bars, first stage on top, growing from the side the language starts on.
      s.addChart("bar", series, {
        ...common,
        barDir: "bar",
        barGrouping: c.type === "stacked_bar" ? "stacked" : "clustered",
        catAxisOrientation: axis(true),
        valAxisOrientation: axis(rtl),
      });
    else s.addChart("bar", series, { ...common, barDir: "col", catAxisOrientation: axis(rtl) });
    s.addText(t(legend), { ...base, x: MARGIN, y: BODY_Y + BODY_H - 0.3, w: BODY_W, h: 0.3, fontSize: 11, color: MUTED });
  }

  function paragraphs(title: string, items: Paragraph[]) {
    const pages: Paragraph[][] = [[]];
    let used = 0;
    for (const p of items) {
      const lines = Math.ceil(p.text.length / CHARS_PER_LINE) + (p.kind === "heading" ? 1 : 0);
      // A heading never ends a slide.
      const room = used + lines + (p.kind === "heading" ? 2 : 0);
      if (room > LINES_PER_SLIDE && pages[pages.length - 1].length) {
        pages.push([]);
        used = 0;
      }
      pages[pages.length - 1].push(p);
      used += lines;
    }
    pages
      .filter((page) => page.length)
      .forEach((page, i) => {
        const s = slide(i === 0 ? title : `${title} ${L.continued}`);
        const runs = page.flatMap((p) => {
          const parts = parseInline(p.text);
          return parts.map((part, k) => ({
            text: t(part.text),
            options: {
              ...base,
              bold: part.bold || p.kind === "heading",
              fontSize: p.kind === "heading" ? 18 : 16,
              ...(k === 0 && p.kind === "bullet" ? { bullet: true } : {}),
              ...(k === 0 && p.kind === "number" ? { bullet: { type: "number" as const } } : {}),
              ...(k === parts.length - 1 ? { breakLine: true } : {}),
            },
          }));
        });
        if (runs.length)
          s.addText(runs, { ...base, x: MARGIN, y: BODY_Y, w: BODY_W, h: BODY_H, valign: "top", paraSpaceAfter: 8, fit: "shrink" });
      });
  }

  // Markdown as slides: a new section at each top heading, tables on slides of their own.
  function markdown(title: string, source: string) {
    let heading = title;
    let items: Paragraph[] = [];
    const flush = () => {
      if (items.length) paragraphs(heading, items);
      items = [];
    };
    for (const block of parseMarkdown(source)) {
      if (block.type === "heading" && block.level <= 2) {
        flush();
        heading = block.text.replace(/\*\*/g, "");
      } else if (block.type === "table") {
        flush();
        table(heading, block.header.map(plain), block.rows.map((r) => r.map(plain)), block.header.map(() => 1 / block.header.length));
      } else items.push(...toParagraphs(block));
    }
    flush();
  }

  function roadmap(items: ReportData["roadmap"]) {
    if (!items.length) return;
    const c = L.columns;
    table(
      L.roadmap,
      [c.workstream, c.item, c.weeks, c.owner],
      sortRoadmap(items).map((r) => [
        r.workstream,
        r.item,
        r.start_week === r.end_week ? fill(L.weekOne, { n: r.start_week }) : fill(L.weekRange, { start: r.start_week, end: r.end_week }),
        r.owner,
      ]),
      [0.2, 0.45, 0.2, 0.15],
    );
  }

  function activities(data: ReportData) {
    if (!data.activities.length) return;
    const a = L.activities;
    const costs = activityCosts(data.activities, data.budget?.currency ?? null);
    const figure = (f: ActivityFigure, unit: string | null) => `${value({ value: knownValue(f), unit })} (${origin(f.origin)})`;
    const money = (n: number, currency: string | null) => value({ value: n, unit: currency });
    table(
      a.title,
      [a.activity, a.owner, a.weeks, a.cost, a.kpi, a.result],
      [
        ...sortActivities(data.activities).map((x) => [
          x.activity,
          x.owner,
          x.start_week === x.end_week ? `${x.start_week}` : `${x.start_week}-${x.end_week}`,
          figure(x.cost, x.cost.unit ?? costs.currency),
          x.kpi,
          figure(x.result, x.result.unit),
        ]),
        [a.total, "", "", money(costs.total, costs.currency), data.budget ? a.budget : "", data.budget ? money(data.budget.value, data.budget.currency) : ""],
      ],
      [0.28, 0.14, 0.08, 0.18, 0.14, 0.18],
      ACTIVITIES_PER_SLIDE,
    );
  }

  const category = (i: CalendarEntry) =>
    i.category ? L.posts[i.category === "lead_generation" ? "leadGeneration" : "engagement"] : "";

  // One post on one slide: the Arabic copy and the English copy side by side, each in its own
  // direction, with the report's start side first.
  function post(i: CalendarEntry) {
    const s = slide([i.date, i.pillar].filter(Boolean).join("  ·  "));
    s.addText(t([category(i), i.format, i.topic].filter(Boolean).join("  ·  ")), {
      ...base, x: MARGIN, y: 1.2, w: BODY_W, h: 0.55, fontSize: 13, color: MUTED, fit: "shrink",
    });
    const p = L.posts;
    const value = (field: string) => (i as Record<string, unknown>)[field] as string;
    // An article's body is far longer than a slide: the deck carries what describes it.
    const parts = entryParts(i).filter((x) => x.part !== "body");
    const column_ = (language: "ar" | "en"): [string, string][] =>
      parts
        .filter((x) => x.language === language)
        .map((x) => {
          const label = partLabel(p, i.channel_key, x.part);
          return [x.part === "on_screen" ? `${label} · ${language === "ar" ? p.arabic : p.english}` : label, value(x.field)];
        });
    const arabic = column_("ar");
    const english = column_("en");
    const both = arabic.length > 0 && english.length > 0;
    // What has no language (the call to action, the sound) goes with the English copy, or with the
    // Arabic when that is all there is. Notes for the designer stay out of the deck.
    for (const x of parts)
      if (x.part === "cta" || x.part === "sound") (english.length ? english : arabic).push([partLabel(p, i.channel_key, x.part), value(x.field)]);
    const gap = 0.35;
    const w = both ? (BODY_W - gap) / 2 : BODY_W;
    const column = (language: "ar" | "en", parts: [string, string][], x: number) => {
      const right = language === "ar";
      const own = { fontFace: right ? "Arial" : "Calibri", color: INK, rtlMode: right, align: (right ? "right" : "left") as "right" | "left", lang: right ? "ar-EG" : "en-US" };
      const runs = parts.flatMap(([label, text]) =>
        text
          ? [
              { text: right ? markNumbers(label) : label, options: { ...own, bold: true, fontSize: 10, color: MUTED, breakLine: true } },
              { text: right ? markNumbers(text) : text, options: { ...own, fontSize: 12, breakLine: true } },
            ]
          : [],
      );
      if (runs.length) s.addText(runs, { ...own, x, y: 1.85, w, h: 4.9, valign: "top", paraSpaceAfter: 4, fit: "shrink" });
    };
    const near = MARGIN;
    const far = both ? MARGIN + w + gap : MARGIN;
    column("ar", arabic, both && rtl ? far : near);
    column("en", english, both && !rtl ? far : near);
  }

  function calendar(items: ReportData["calendar"]) {
    if (!items.length) return;
    const c = L.columns;
    const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
    if (!hasPosts(sorted))
      return table(L.calendar, [c.date, c.channel, c.format, c.topic], sorted.map((i) => [i.date, i.channel, i.format, i.topic]), [0.14, 0.18, 0.18, 0.5]);
    table(L.calendar, [c.date, L.posts.mix, c.format, c.topic], sorted.map((i) => [i.date, category(i), i.format, i.topic]), [0.13, 0.19, 0.24, 0.44]);
    sorted.forEach(post);
  }

  function limitations(data: ReportData) {
    const section = (title: string, items: string[]): Paragraph[] =>
      items.length ? [{ text: title, kind: "heading" }, ...items.map((text) => ({ text, kind: "bullet" as const }))] : [];
    const items = [...section(L.gaps, data.data_gaps), ...section(L.assumptions, data.assumptions), ...section(L.risks, data.risks)];
    if (items.length) paragraphs(L.limitations, items);
  }

  return { pptx, cover, tiles, chart, markdown, roadmap, activities, calendar, limitations, table, value, origin, why };
}

const plain = (s: string) => s.replace(/\*\*/g, "");

function toParagraphs(block: Exclude<MdBlock, { type: "table" }>): Paragraph[] {
  if (block.type === "heading") return [{ text: block.text, kind: "heading" }];
  if (block.type === "list") return block.items.map((text) => ({ text, kind: block.ordered ? "number" : "bullet" }));
  return [{ text: block.text, kind: "text" }];
}

export async function buildDeck(input: DeckInput): Promise<Uint8Array> {
  const deck = writer(input);
  const L = input.labels;
  const data = input.data;
  deck.cover();
  const { tiles, rest } = splitMetrics(data?.metrics ?? []);
  deck.tiles(tiles);
  if (input.narrative.trim()) deck.markdown(L.summary, input.narrative);
  for (const c of dedupeCharts(data?.charts ?? [])) deck.chart(c);
  if (data) {
    deck.roadmap(data.roadmap);
    deck.activities(data);
    deck.calendar(data.calendar);
    if (rest.length)
      deck.table(
        L.moreFigures,
        [L.columns.figure, L.columns.value, L.columns.basis, L.columns.note],
        rest.map((m) => [m.label, deck.value(m), deck.origin(m.origin), deck.why(m)]),
        [0.3, 0.18, 0.17, 0.35],
      );
    deck.limitations(data);
  }
  for (const a of input.appendices) deck.markdown(a.title, a.narrative);
  return tidy((await deck.pptx.write({ outputType: "nodebuffer" })) as Uint8Array);
}

// The library declares a slide master for every slide and writes only one. Some programs refuse a
// file that names parts it does not hold, so those declarations are taken out.
async function tidy(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const types = await zip.file("[Content_Types].xml")!.async("string");
  zip.file(
    "[Content_Types].xml",
    types.replace(/<Override [^>]*PartName="\/([^"]+)"[^>]*\/>/g, (tag, part: string) => (zip.file(part) ? tag : "")),
  );
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
