import ExcelJS from "exceljs";
import type JSZip from "jszip";
import Papa from "papaparse";
import type { Table } from "./mask";
import {
  KEPT_PARTS,
  SHEET_PATH,
  locateFirstSheet,
  MAX_CELLS,
  MAX_COLUMNS,
  MAX_ROWS,
  minimalWorkbookParts,
  vetSheetXml,
} from "./xlsx-guard";
import { ScanFailure } from "./xml-scan";
import { rebuildVerifiedZip, XLSX_CAPS } from "./zip-guard";

export type { Table } from "./mask";

/** Task 7 maps `too_many_columns` to the existing `unsupported` parse error. */
export type DataParseError = "no_text" | "corrupt" | "too_many_rows" | "too_many_columns";
export type DataParseResult = { ok: true; table: Table } | { ok: false; error: DataParseError };

// MAX_CELLS bounds rows x columns of the parsed table; over it -> too_many_rows.
export { MAX_CELLS, MAX_COLUMNS, MAX_ROWS };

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


/** The first worksheet's path inside the archive (workbook order, else the lowest-numbered sheet). */
export async function firstSheetPath(zip: JSZip): Promise<string | null> {
  return (await locateFirstSheet(zip))?.path ?? null;
}

async function parseXlsx(bytes: Uint8Array): Promise<DataParseResult> {
  // exceljs inflates without a limit, so it only ever sees an archive verified through the capped
  // stream that holds only the first worksheet.
  const rebuilt = await rebuildVerifiedZip(bytes, {
    caps: XLSX_CAPS,
    select: async (zip) => {
      const info = await locateFirstSheet(zip);
      if (!info) throw new ScanFailure("corrupt");
      const parts = minimalWorkbookParts(info);
      return {
        keep: (name) => name === info.path || KEPT_PARTS.has(name),
        extra: { "xl/workbook.xml": parts.workbook, "xl/_rels/workbook.xml.rels": parts.rels },
      };
    },
    onEntry: (name, raw) => {
      if (SHEET_PATH.test(name)) return vetSheetXml(raw);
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
    if (e instanceof ParseFailure || e instanceof ScanFailure) return { ok: false, error: e.code };
    return { ok: false, error: "corrupt" };
  }
}
