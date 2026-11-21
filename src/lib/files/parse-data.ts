import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { Table } from "./mask";
import { rebuildVerifiedZip, XLSX_CAPS } from "./zip-guard";

export type { Table } from "./mask";

export type DataParseResult =
  | { ok: true; table: Table }
  | { ok: false; error: "no_text" | "corrupt" | "too_many_rows" };

export const MAX_ROWS = 100_000;

class TooManyRows extends Error {}

// Postgres text and jsonb reject NUL, so it never reaches storage.
function clean(v: string): string {
  return v.replace(/\u0000/g, "");
}

// The first non-empty row is the header; later rows are padded or trimmed to its width.
function buildTable(raw: string[][]): DataParseResult {
  const rows = raw.map((r) => r.map(clean)).filter((r) => r.some((v) => v.trim() !== ""));
  if (rows.length === 0) return { ok: false, error: "no_text" };
  if (rows.length - 1 > MAX_ROWS) return { ok: false, error: "too_many_rows" };
  const [head, ...body] = rows;
  let width = head.length;
  while (width > 0 && head[width - 1].trim() === "") width--;
  const headers = head.slice(0, width).map((h, i) => (h.trim() === "" ? `column_${i + 1}` : h));
  const fixed = body.map((r) => headers.map((_, i) => r[i] ?? ""));
  return { ok: true, table: { headers, rows: fixed } };
}

function parseCsv(bytes: Uint8Array): DataParseResult {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^\uFEFF/, "");
  // preview stops parsing once the header plus one row beyond the cap has been read.
  const { data } = Papa.parse<string[]>(text, { skipEmptyLines: true, preview: MAX_ROWS + 2 });
  return buildTable(data.map((r) => r.map(String)));
}

function cellText(v: ExcelJS.CellValue | undefined): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((p) => p.text).join("");
    if ("formula" in v || "sharedFormula" in v) return cellText((v as { result?: ExcelJS.CellValue }).result);
    if ("hyperlink" in v) return cellText(v.text);
    if ("error" in v) return "";
    return "";
  }
  return String(v);
}

// Counts <row> elements without parsing, so an oversized sheet is rejected before exceljs materialises it.
function countSheetRows(raw: Uint8Array): number {
  const xml = Buffer.from(raw).toString("latin1");
  let count = 0;
  for (let i = xml.indexOf("<row"); i !== -1; i = xml.indexOf("<row", i + 4)) {
    const next = xml[i + 4];
    if (next === " " || next === ">" || next === "/") count++;
  }
  return count;
}

async function parseXlsx(bytes: Uint8Array): Promise<DataParseResult> {
  // exceljs inflates without a limit, so it only ever sees an archive verified through the capped stream.
  const rebuilt = await rebuildVerifiedZip(bytes, XLSX_CAPS, (name, raw) => {
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(name) && countSheetRows(raw) > MAX_ROWS + 1) throw new TooManyRows();
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(rebuilt) as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { ok: false, error: "no_text" };
  const raw: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    if (raw.length > MAX_ROWS + 1) return; // eachRow cannot break; skip the work once over the cap
    const values = row.values as ExcelJS.CellValue[];
    raw.push(Array.from({ length: Math.max(values.length - 1, 0) }, (_, i) => cellText(values[i + 1])));
  });
  return buildTable(raw);
}

export async function parseDataFile(bytes: Uint8Array, ext: "csv" | "xlsx"): Promise<DataParseResult> {
  try {
    return ext === "csv" ? parseCsv(bytes) : await parseXlsx(bytes);
  } catch (e) {
    if (e instanceof TooManyRows) return { ok: false, error: "too_many_rows" };
    return { ok: false, error: "corrupt" };
  }
}
