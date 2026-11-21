import ExcelJS from "exceljs";
import JSZip from "jszip";
import Papa from "papaparse";
import type { Table } from "./mask";
import { readEntryCapped, rebuildVerifiedZip, XLSX_CAPS } from "./zip-guard";

export type { Table } from "./mask";

/** Task 7 maps `too_many_columns` to the existing `unsupported` parse error. */
export type DataParseError = "no_text" | "corrupt" | "too_many_rows" | "too_many_columns";
export type DataParseResult = { ok: true; table: Table } | { ok: false; error: DataParseError };

export const MAX_ROWS = 100_000;
export const MAX_COLUMNS = 500;
// rows x columns bound for the parsed table (and exceljs' cell objects); over it -> too_many_rows.
export const MAX_CELLS = 2_000_000;

class ParseFailure extends Error {
  constructor(readonly code: DataParseError) {
    super(code);
  }
}

// Postgres text and jsonb reject NUL, so it never reaches storage.
function clean(v: string): string {
  return v.replace(/\u0000/g, "");
}

// Accumulates rows under the caps. The first non-blank row is the header; later rows are
// padded or trimmed to its width as they arrive, so nothing wider is ever retained.
class TableBuilder {
  headers: string[] | null = null;
  readonly rows: string[][] = [];

  get width(): number {
    return this.headers?.length ?? 0;
  }

  push(raw: string[]): void {
    // Blank test and width checks run on the source row; only header-width cells are ever copied.
    if (!raw.some((v) => clean(v).trim() !== "")) return;
    const headers = this.headers;
    if (!headers) {
      let width = raw.length;
      while (width > 0 && clean(raw[width - 1]).trim() === "") width--;
      if (width > MAX_COLUMNS) throw new ParseFailure("too_many_columns");
      this.headers = raw.slice(0, width).map((h, i) => (clean(h).trim() === "" ? `column_${i + 1}` : clean(h)));
      return;
    }
    if (this.rows.length >= MAX_ROWS) throw new ParseFailure("too_many_rows");
    if ((this.rows.length + 1) * headers.length > MAX_CELLS) throw new ParseFailure("too_many_rows");
    this.rows.push(headers.map((_, i) => clean(raw[i] ?? "")));
  }

  result(): DataParseResult {
    if (!this.headers) return { ok: false, error: "no_text" };
    return { ok: true, table: { headers: this.headers, rows: this.rows } };
  }
}

function parseCsv(bytes: Uint8Array): DataParseResult {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
  const builder = new TableBuilder();
  const failure: { error: ParseFailure | null } = { error: null };
  // Rows are consumed one at a time so the caps abort the parse early.
  Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
    step: (result, parser) => {
      try {
        builder.push(result.data);
      } catch (e) {
        if (!(e instanceof ParseFailure)) throw e;
        failure.error = e;
        parser.abort();
      }
    },
  });
  if (failure.error) throw failure.error;
  return builder.result();
}

function cellText(v: ExcelJS.CellValue | undefined): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((p) => p.text).join("");
    if ("formula" in v || "sharedFormula" in v) return cellText((v as { result?: ExcelJS.CellValue }).result);
    if ("hyperlink" in v) return cellText(v.text);
    return "";
  }
  return String(v);
}

const SHEET_PATH = /^xl\/worksheets\/[^/]+\.xml$/;

// Attributes of one XML tag, parsed with a fixed linear pattern (never a pattern built from file content).
function tagAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs.set(m[1], m[2] ?? m[3] ?? "");
  return attrs;
}

// Resolves a relationship Target (relative to xl/, or absolute) to a normalised zip path.
function resolveTarget(target: string): string {
  const parts: string[] = [];
  const full = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  for (const seg of full.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

// Decides the first worksheet from workbook.xml order and its relationships, falling back to
// the lowest-numbered sheet file when those cannot be read.
export async function firstSheetPath(zip: JSZip): Promise<string | null> {
  const sheets = Object.keys(zip.files).filter((n) => SHEET_PATH.test(n));
  try {
    const text = async (name: string) =>
      new TextDecoder().decode(await readEntryCapped(zip, name, 2 * 1024 * 1024, 2 * 1024 * 1024));
    const sheetTag = /<sheet\b[^>]*>/.exec(await text("xl/workbook.xml"))?.[0];
    const sheetAttrs = sheetTag ? tagAttributes(sheetTag) : new Map<string, string>();
    const rid = [...sheetAttrs].find(([k]) => k.endsWith(":id"))?.[1];
    if (rid !== undefined) {
      for (const m of (await text("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b[^>]*>/g)) {
        const attrs = tagAttributes(m[0]);
        const target = attrs.get("Target");
        if (attrs.get("Id") === rid && target !== undefined) {
          const path = resolveTarget(target);
          if (sheets.includes(path)) return path;
        }
      }
    }
  } catch {
    // fall through to the numbered fallback
  }
  const num = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? Infinity);
  return [...sheets].sort((a, b) => num(a) - num(b))[0] ?? null;
}

const isTagEnd = (code: number) => code === 32 || code === 9 || code === 10 || code === 13 || code === 62 || code === 47;

// Scans the sheet XML without parsing it, so an oversized or too-wide sheet is rejected before
// exceljs materialises it. Cell references are read from each <c r="..."> start tag.
function scanSheet(raw: Uint8Array): void {
  const xml = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString("latin1");
  let rows = 0;
  for (let i = xml.indexOf("<row"); i !== -1; i = xml.indexOf("<row", i + 4)) {
    if (isTagEnd(xml.charCodeAt(i + 4)) && ++rows > MAX_ROWS + 1) throw new ParseFailure("too_many_rows");
  }
  let cells = 0;
  for (let i = xml.indexOf("<c"); i !== -1; i = xml.indexOf("<c", i + 2)) {
    if (!isTagEnd(xml.charCodeAt(i + 2))) continue;
    if (++cells > MAX_CELLS) throw new ParseFailure("too_many_rows");
    const end = xml.indexOf(">", i);
    const tag = xml.slice(i, end === -1 ? i + 200 : Math.min(end, i + 200));
    const letters = /\sr\s*=\s*["']([A-Za-z]+)/.exec(tag)?.[1];
    if (letters === undefined) continue;
    let col = 0;
    for (const ch of letters.toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
    if (letters.length > 4 || col > MAX_COLUMNS) throw new ParseFailure("too_many_columns");
  }
}

async function parseXlsx(bytes: Uint8Array): Promise<DataParseResult> {
  // exceljs inflates without a limit, so it only ever sees an archive verified through the capped
  // stream that holds only the first worksheet.
  const rebuilt = await rebuildVerifiedZip(bytes, {
    caps: XLSX_CAPS,
    select: async (zip) => {
      const first = await firstSheetPath(zip);
      return (name) => !SHEET_PATH.test(name) || name === first;
    },
    onEntry: (name, raw) => {
      if (SHEET_PATH.test(name)) scanSheet(raw);
    },
  });
  const workbook = new ExcelJS.Workbook();
  // A view over the rebuilt bytes avoids a second full copy.
  const view = Buffer.from(rebuilt.buffer, rebuilt.byteOffset, rebuilt.byteLength);
  await workbook.xlsx.load(view as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { ok: false, error: "no_text" };
  const builder = new TableBuilder();
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as ExcelJS.CellValue[]; // sparse: length is the highest used column
    if (builder.headers === null) {
      // checked before any expansion so a cell at column XFD cannot allocate 16k entries per row
      if (values.length - 1 > MAX_COLUMNS) throw new ParseFailure("too_many_columns");
      builder.push(Array.from({ length: Math.max(values.length - 1, 0) }, (_, i) => cellText(values[i + 1])));
    } else {
      builder.push(Array.from({ length: builder.width }, (_, i) => cellText(values[i + 1])));
    }
  });
  return builder.result();
}

export async function parseDataFile(bytes: Uint8Array, ext: "csv" | "xlsx"): Promise<DataParseResult> {
  try {
    return ext === "csv" ? parseCsv(bytes) : await parseXlsx(bytes);
  } catch (e) {
    if (e instanceof ParseFailure) return { ok: false, error: e.code };
    return { ok: false, error: "corrupt" };
  }
}
