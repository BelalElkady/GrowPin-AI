import JSZip from "jszip";
import Papa from "papaparse";
import { ParseFailure, TableBuilder, type DataParseError as TableParseError, type DataParseResult } from "./table";
import { locateParts, readXlsx } from "./xlsx-reader";
import { assertDeclaredSizes, EntryTooLarge, XLSX_CAPS } from "./zip-guard";

export type { Table } from "./mask";
export type { DataParseResult };
/** Task 7 maps `too_many_columns` to the existing `unsupported` parse error. */
export type DataParseError = TableParseError;

// MAX_CELLS bounds rows x columns of the parsed table; over it -> too_many_rows.
export { MAX_CELLS, MAX_COLUMNS, MAX_ROWS } from "./table";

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

/** The first worksheet's path inside the archive (workbook order, else the lowest-numbered sheet). */
export async function firstSheetPath(zip: JSZip): Promise<string | null> {
  return (await locateParts(zip))?.sheet ?? null;
}

async function parseXlsx(bytes: Uint8Array): Promise<DataParseResult> {
  const zip = await JSZip.loadAsync(bytes);
  try {
    assertDeclaredSizes(zip, XLSX_CAPS);
    const builder = new TableBuilder();
    await readXlsx(zip, builder);
    return builder.result();
  } catch (e) {
    // A worksheet over the size cap is a sheet with more rows than we read, not a damaged file
    // (~45,000 rows x 20 columns already reach it). Any other over-cap part stays corrupt.
    if (e instanceof EntryTooLarge && e.entry === (await firstSheetPath(zip).catch(() => null))) {
      throw new ParseFailure("too_many_rows");
    }
    throw e;
  }
}

export async function parseDataFile(bytes: Uint8Array, ext: "csv" | "xlsx"): Promise<DataParseResult> {
  try {
    return ext === "csv" ? parseCsv(bytes) : await parseXlsx(bytes);
  } catch (e) {
    // Anything else (a malformed zip or XML part, an over-cap entry) is a corrupt file.
    return { ok: false, error: e instanceof ParseFailure ? e.code : "corrupt" };
  }
}
