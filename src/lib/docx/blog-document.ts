// A blog calendar as the document a client can publish from: what it covers, the schedule, then one
// article a page with real headings. Arabic reads right to left.
import { AlignmentType, Document, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { markNumbers } from "@/lib/i18n/numbers";
import { textDirection } from "@/lib/i18n/direction";
import type { CalendarEntry } from "@/lib/reports/calendar";
import { parseInline, parseMarkdown } from "@/lib/reports/markdown";
import { partLabel } from "@/lib/reports/part-labels";
import type { BlogDocumentLabels } from "./labels";

export type BlogDocumentInput = {
  language: "en" | "ar";
  title: string;
  narrative: string;
  items: CalendarEntry[];
  labels: BlogDocumentLabels;
};

type Language = "en" | "ar";
type Block = Paragraph | Table;
type Options = Omit<ConstructorParameters<typeof Paragraph>[0] & object, "children" | "text" | "bidirectional">;

const ORDERED = "article-steps";

const value = (i: CalendarEntry, field: string) => String((i as Record<string, unknown>)[field] ?? "").trim();

export async function buildBlogDocument(input: BlogDocumentInput): Promise<Uint8Array> {
  const L = input.labels;
  const items = [...input.items].filter((i) => i.channel_key === "blog").sort((a, b) => a.date.localeCompare(b.date));
  // The report's own language leads.
  const languages: Language[] = input.language === "ar" ? ["ar", "en"] : ["en", "ar"];
  const directionOf = (text: string): Language => (textDirection(text) === "rtl" ? "ar" : textDirection(text) === "ltr" ? "en" : input.language);

  const run = (text: string, language: Language, bold = false) =>
    new TextRun({ text: language === "ar" ? markNumbers(text) : text, bold, rightToLeft: language === "ar" });
  // In a right-to-left paragraph the start side is the right one, so no alignment is set.
  const paragraph = (text: string, language: Language = directionOf(text), options: Options = {}, bold = false) =>
    new Paragraph({
      ...options,
      bidirectional: language === "ar",
      children: parseInline(text).map((p) => run(p.text, language, bold || p.bold)),
    });

  const table = (header: string[], rows: string[][]) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: input.language === "ar",
      rows: [header, ...rows].map(
        (cells, r) => new TableRow({ tableHeader: r === 0, children: cells.map((c) => new TableCell({ children: [paragraph(c, directionOf(c), {}, r === 0)] })) }),
      ),
    });

  let list = 0;
  const markdown = (text: string, language: Language): Block[] =>
    parseMarkdown(text).flatMap((b): Block[] => {
      if (b.type === "heading") return [paragraph(b.text, language, { heading: b.level <= 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3 })];
      if (b.type === "paragraph") return [paragraph(b.text, language)];
      if (b.type === "table") return [table(b.header, b.rows)];
      list += 1;
      return b.items.map((item) => paragraph(item, language, b.ordered ? { numbering: { reference: ORDERED, level: 0, instance: list } } : { bullet: { level: 0 } }));
    });

  const titleOf = (i: CalendarEntry, l: Language) => value(i, `title_${l}`);
  const written = languages.flatMap((l) => items.filter((i) => titleOf(i, l) || value(i, `body_${l}`)).map((item) => ({ item, language: l })));
  const day = (date: string) =>
    new Intl.DateTimeFormat(input.language === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const period = items.length
    ? L.period.replace("{from}", day(items[0].date)).replace("{to}", day(items[items.length - 1].date))
    : "";

  const front: Block[] = [
    paragraph(input.title, directionOf(input.title), { heading: HeadingLevel.TITLE }),
    paragraph(period, input.language),
    paragraph(L.overview, input.language, { heading: HeadingLevel.HEADING_1 }),
    ...markdown(input.narrative, input.language),
    paragraph(L.schedule, input.language, { heading: HeadingLevel.HEADING_1 }),
    table(
      [L.date, L.title, L.keyword, L.category],
      written.map(({ item, language }) => [
        day(item.date),
        titleOf(item, language) || item.topic,
        value(item, `focus_keyword_${language}`),
        item.category ? L.categories[item.category] : "",
      ]),
    ),
  ];

  const articles = written.flatMap(({ item, language }): Block[] => {
    const facts = (["meta_description", "slug", "focus_keyword"] as const)
      .filter((part) => value(item, `${part}_${language}`))
      .map((part) =>
        new Paragraph({
          bidirectional: language === "ar",
          children: [run(`${L.part[part]}: `, input.language, true), run(value(item, `${part}_${language}`), part === "slug" ? "en" : language)],
        }),
      );
    // The featured-image prompt is in English whatever the article's language.
    const prompt = value(item, "image_prompt");
    if (prompt)
      facts.push(
        new Paragraph({ bidirectional: language === "ar", children: [run(`${partLabel(L, "blog", "image_prompt")}: `, input.language, true), run(prompt, "en")] }),
      );
    return [
      paragraph(titleOf(item, language) || item.topic, language, { heading: HeadingLevel.HEADING_1, pageBreakBefore: true }),
      ...facts,
      ...markdown(value(item, `body_${language}`), language),
    ];
  });

  const document = new Document({
    title: input.title,
    numbering: {
      config: [{ reference: ORDERED, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }],
    },
    sections: [{ children: [...front, ...articles] }],
  });
  return new Uint8Array(await Packer.toBuffer(document));
}
