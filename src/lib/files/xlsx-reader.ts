// A direct, bounded XLSX reader. It inflates only the parts it needs (workbook, its relationships,
// the first worksheet, shared strings and styles) through the capped zip stream, walks them once
// with the linear tokenizer in xml-scan.ts, and builds nothing but the Table: no cell objects, no
// merges, validations, column ranges or formats are ever expanded.
import type JSZip from "jszip";
import { isBlank, MAX_CELLS, MAX_COLUMNS, ParseFailure, type TableBuilder } from "./table";
import { cut, decodeText, ScanFailure, scanXml, type Tag } from "./xml-scan";
import { readEntryCapped, XLSX_CAPS } from "./zip-guard";

/** Excel's own limit on the characters in one cell. */
export const MAX_CELL_CHARS = 32_767;
export const MAX_SHARED_STRINGS = 2_000_000;
export const MAX_SHARED_CHARS = 32 * 1024 * 1024;
export const MAX_CELL_FORMATS = 100_000; // Excel allows 64,000
export const MAX_NUMBER_FORMATS = 10_000;
export const MAX_FORMAT_CODE_CHARS = 256; // Excel allows 255; longer codes are never dates
const MAX_WORKBOOK_PART_BYTES = 2 * 1024 * 1024;
const MAX_SHEET_COLUMN = 16_384; // XFD
const MAX_SHEET_ROW = 1_048_576;

const corrupt = (): never => {
  throw new ScanFailure();
};

// ---------------------------------------------------------------------------------------------
// Workbook: which parts to read

export type WorkbookParts = { sheet: string; date1904: boolean; sharedStrings: string | null; styles: string | null };

const SHEET_DIR = "xl/worksheets/";
const isSheetPath = (n: string) => n.startsWith(SHEET_DIR) && n.endsWith(".xml") && !n.includes("/", SHEET_DIR.length);

// The number before ".xml" (sheet12.xml -> 12), read without a regex.
function trailingNumber(name: string): number {
  const end = name.length - ".xml".length;
  let start = end;
  while (start > 0 && start > end - 9 && name.charCodeAt(start - 1) >= 48 && name.charCodeAt(start - 1) <= 57) start--;
  return start === end ? Infinity : Number(name.slice(start, end));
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

export function decodeXml(raw: Uint8Array): string {
  if (raw[0] === 0xff && raw[1] === 0xfe) return new TextDecoder("utf-16le").decode(raw);
  if (raw[0] === 0xfe && raw[1] === 0xff) return new TextDecoder("utf-16be").decode(raw);
  return new TextDecoder("utf-8").decode(raw); // strips a UTF-8 BOM; invalid bytes become U+FFFD
}

/**
 * Finds the first worksheet in workbook order (any visibility), the 1904 date flag and the shared
 * strings and styles parts. Falls back to the lowest-numbered sheet when the workbook cannot be read.
 */
export async function locateParts(zip: JSZip): Promise<WorkbookParts | null> {
  const names = Object.keys(zip.files);
  const sheets = new Set(names.filter(isSheetPath));
  const has = (n: string) => zip.files[n] !== undefined && !zip.files[n].dir;
  const defaults = {
    sharedStrings: has("xl/sharedStrings.xml") ? "xl/sharedStrings.xml" : null,
    styles: has("xl/styles.xml") ? "xl/styles.xml" : null,
  };
  const fallback = (): WorkbookParts | null => {
    let best: string | null = null;
    for (const s of sheets) if (best === null || trailingNumber(s) < trailingNumber(best)) best = s;
    return best === null ? null : { sheet: best, date1904: false, ...defaults };
  };
  const text = async (name: string) =>
    decodeXml(await readEntryCapped(zip, name, MAX_WORKBOOK_PART_BYTES, MAX_WORKBOOK_PART_BYTES));
  try {
    let first: string | null = null;
    let date1904 = false;
    scanXml(await text("xl/workbook.xml"), {
      open(tag, depth) {
        if (tag.local === "sheet" && depth === 2 && first === null) {
          first = tag.attrWithPrefix("id") ?? null;
        } else if (tag.local === "workbookPr" && depth === 1) {
          const v = tag.attr("date1904", 8);
          date1904 = v === "1" || v === "true";
        }
      },
    });
    const rid = first as string | null;
    if (rid === null) return fallback();
    let sheet: string | null = null;
    let sharedStrings = defaults.sharedStrings;
    let styles = defaults.styles;
    let sawShared = false;
    let sawStyles = false;
    scanXml(await text("xl/_rels/workbook.xml.rels"), {
      open(tag, depth) {
        if (tag.local !== "Relationship" || depth !== 1) return;
        const target = tag.attr("Target");
        if (target === undefined) return;
        const type = tag.attr("Type") ?? "";
        if (sheet === null && tag.attr("Id") === rid) {
          const resolved = resolveTarget(target);
          if (sheets.has(resolved)) sheet = resolved;
        } else if (!sawShared && type.endsWith("/sharedStrings")) {
          sawShared = true;
          if (has(resolveTarget(target))) sharedStrings = resolveTarget(target);
        } else if (!sawStyles && type.endsWith("/styles")) {
          sawStyles = true;
          if (has(resolveTarget(target))) styles = resolveTarget(target);
        }
      },
    });
    return sheet === null ? fallback() : { sheet, date1904, sharedStrings, styles };
  } catch {
    return fallback();
  }
}

// ---------------------------------------------------------------------------------------------
// Shared strings

export type SharedStrings = { strings: string[]; blank: boolean[] };

/**
 * Every <si> as one string: plain or rich-text runs joined once here, phonetic runs skipped. Whether
 * each string is blank is also decided once here, so cells referencing it never rescan it.
 */
export function parseSharedStrings(xml: string): SharedStrings {
  const out: string[] = [];
  const blank: boolean[] = [];
  const path: string[] = [];
  let parts: string[] = [];
  let length = 0;
  let collecting = false;
  let total = 0;
  scanXml(xml, {
    open(tag, depth) {
      path[depth] = tag.local;
      if (depth === 1 && tag.local === "si") {
        parts = [];
        length = 0;
      } else if (tag.local === "t" && path[1] === "si" && (depth === 2 || (depth === 3 && path[2] === "r"))) {
        collecting = true;
      }
    },
    close(local, depth) {
      if (local === "t") collecting = false;
      if (depth === 1 && local === "si") {
        if (out.length >= MAX_SHARED_STRINGS) corrupt();
        const s = parts.length === 1 ? parts[0] : parts.join("");
        total += s.length;
        if (total > MAX_SHARED_CHARS) corrupt();
        out.push(s);
        blank.push(isBlank(s));
      }
    },
    text(src, start, end, cdata) {
      if (!collecting || length >= MAX_CELL_CHARS) return;
      const piece = decodeText(src, start, end, MAX_CELL_CHARS - length, cdata);
      parts.push(piece);
      length += piece.length;
    },
  });
  return { strings: out, blank };
}

// ---------------------------------------------------------------------------------------------
// Styles: which cell formats are dates

// Built-in date/time formats: 14-22 and 45-47, plus the East Asian locale dates 27-36 and 50-58.
function isBuiltinDate(id: number): boolean {
  return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
}

/**
 * Whether a custom number format shows a date or time, by one linear pass: quoted literals,
 * escaped characters (\x, _x, *x) and bracketed sections ([Red], [$-409], [h]) are skipped, then
 * any y, m, d, h or s marks a date. Codes longer than Excel allows are never dates.
 */
export function isDateFormat(code: string): boolean {
  if (code.length > MAX_FORMAT_CODE_CHARS) return false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "[") {
      const end = code.indexOf(c === '"' ? '"' : "]", i + 1);
      if (end === -1) return false;
      i = end;
    } else if (c === "\\" || c === "_" || c === "*") {
      i++;
    } else if ("ymdhsYMDHS".includes(c)) {
      return true;
    }
  }
  return false;
}

function parseIndex(s: string | undefined, maxDigits = 9): number | null {
  if (s === undefined || s.length === 0 || s.length > maxDigits) return null;
  let v = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return null;
    v = v * 10 + (c - 48);
  }
  return v;
}

/** For every cellXfs entry (a cell's `s` index), whether its number format is a date. */
export function parseDateStyles(xml: string): boolean[] {
  const custom = new Map<number, boolean>();
  const xfFormats: number[] = [];
  const path: string[] = [];
  scanXml(xml, {
    open(tag, depth) {
      path[depth] = tag.local;
      if (depth !== 2) return;
      if (tag.local === "numFmt" && path[1] === "numFmts") {
        if (custom.size >= MAX_NUMBER_FORMATS) corrupt();
        const id = parseIndex(tag.attr("numFmtId", 10));
        const code = tag.attr("formatCode", MAX_FORMAT_CODE_CHARS + 1);
        if (id !== null && code !== undefined && !custom.has(id)) custom.set(id, isDateFormat(code));
      } else if (tag.local === "xf" && path[1] === "cellXfs") {
        if (xfFormats.length >= MAX_CELL_FORMATS) corrupt();
        xfFormats.push(parseIndex(tag.attr("numFmtId", 10)) ?? 0);
      }
    },
  });
  return xfFormats.map((id) => custom.get(id) ?? isBuiltinDate(id));
}

// ---------------------------------------------------------------------------------------------
// Worksheet

// Strict A1 reference: 1-3 capitals and a row number without leading zeros, inside the sheet grid.
export function parseCellRef(s: string): { col: number; row: number } | null {
  let i = 0;
  let col = 0;
  while (i < s.length && i < 3 && s.charCodeAt(i) >= 65 && s.charCodeAt(i) <= 90) col = col * 26 + (s.charCodeAt(i++) - 64);
  if (i === 0 || i >= s.length || s.charCodeAt(i) === 48 /* leading zero */) return null;
  const digits = s.length - i;
  if (digits > 7) return null;
  let row = 0;
  for (; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return null;
    row = row * 10 + (c - 48);
  }
  if (col > MAX_SHEET_COLUMN || row > MAX_SHEET_ROW) return null;
  return { col, row };
}

const isDigit = (c: number) => c >= 48 && c <= 57;

// A plain decimal number literal (sign, digits, fraction, exponent), checked in one pass.
function isNumberLiteral(s: string): boolean {
  let i = 0;
  if (s.charCodeAt(i) === 43 || s.charCodeAt(i) === 45) i++;
  const intStart = i;
  while (i < s.length && isDigit(s.charCodeAt(i))) i++;
  let digits = i - intStart;
  if (s.charCodeAt(i) === 46 /* . */) {
    const fracStart = ++i;
    while (i < s.length && isDigit(s.charCodeAt(i))) i++;
    digits += i - fracStart;
  }
  if (digits === 0) return false;
  if ((s.charCodeAt(i) | 0x20) === 0x65 /* e */) {
    i++;
    if (s.charCodeAt(i) === 43 || s.charCodeAt(i) === 45) i++;
    const start = i;
    while (i < s.length && isDigit(s.charCodeAt(i))) i++;
    if (i === start) return false;
  }
  return i === s.length;
}

const MS_PER_DAY = 86_400_000;
const LAST_SERIAL_1900 = 2_958_465; // 9999-12-31
const DAYS_1900_TO_1904 = 1462;
const YEAR_10000 = Date.UTC(10000, 0, 1);

/** An Excel date serial as ISO YYYY-MM-DD (the time of day is dropped, as before). */
export function serialToIsoDate(serial: number, date1904: boolean): string {
  // The same day in the 1900 system, so one bound covers both systems.
  const serial1900 = date1904 ? serial + DAYS_1900_TO_1904 : serial;
  if (!Number.isFinite(serial) || serial < 0 || serial1900 >= LAST_SERIAL_1900 + 1) return String(serial);
  let days = serial1900;
  if (!date1904) {
    // Excel counts the non-existent 1900-02-29 (serial 60); serials before it are one day later than
    // a plain epoch offset gives.
    if (serial >= 60 && serial < 61) return "1900-02-29";
    if (serial >= 1 && serial < 60) days += 1;
  }
  const ms = Math.round((days - 25569) * MS_PER_DAY);
  if (ms >= YEAR_10000) return String(serial); // a time of day rounding past 9999-12-31
  return new Date(ms).toISOString().slice(0, 10);
}

export type SheetContext = { shared: SharedStrings; dateStyles: readonly boolean[]; date1904: boolean };

/**
 * Streams the worksheet's rows into the builder. The header row is the first non-blank row and may
 * not have a non-blank cell beyond MAX_COLUMNS; later cells beyond the header width are skipped
 * without being decoded. Everything outside <sheetData> is ignored.
 */
export function readSheet(xml: string, ctx: SheetContext, builder: TableBuilder): void {
  const path: string[] = [];
  let cells = 0;
  // current row
  let nextCol = 1;
  // [column, text] of the row's non-empty cells; a row array is only built for a row that is kept
  let rowCells: [number, string][] = [];
  let rowHasText = false;
  // current cell
  let col = 0;
  let skip = false;
  let type = "";
  let isDate = false;
  let inV = false;
  let inT = false;
  let vParts: string[] = [];
  let tParts: string[] = [];
  let vLength = 0;
  let tLength = 0;
  let sharedIndex = -1;

  const collect = (parts: string[], have: number, src: string, start: number, end: number, cdata: boolean): number => {
    if (have >= MAX_CELL_CHARS) return have;
    const room = MAX_CELL_CHARS - have;
    const piece = decodeText(src, start, end, room, cdata);
    parts.push(piece);
    return have + piece.length;
  };

  const cellText = (): string => {
    sharedIndex = -1;
    const v = vParts.length === 1 ? vParts[0] : vParts.join("");
    switch (type) {
      case "inlineStr":
        return tParts.length > 0 ? cut(tParts.join(""), MAX_CELL_CHARS) : v;
      case "s": {
        if (v === "") return "";
        const i = parseIndex(v.trim(), 10);
        if (i === null || i >= ctx.shared.strings.length) corrupt();
        sharedIndex = i as number;
        return ctx.shared.strings[sharedIndex];
      }
      case "str":
        return v;
      case "b": {
        const t = v.trim();
        if (t === "") return "";
        let k = 0;
        if (t.charCodeAt(0) === 43 || t.charCodeAt(0) === 45) k = 1;
        let end = k;
        while (end < t.length && isDigit(t.charCodeAt(end))) end++;
        if (end === k) return "true"; // not a number: as before, parseInt(...) !== 0
        for (let p = k; p < end; p++) if (t.charCodeAt(p) !== 48) return "true";
        return "false";
      }
      case "e":
        return "";
      case "d": {
        const t = v.trim();
        const iso =
          t.length >= 10 &&
          [0, 1, 2, 3, 5, 6, 8, 9].every((p) => isDigit(t.charCodeAt(p))) &&
          t[4] === "-" &&
          t[7] === "-";
        return iso ? t.slice(0, 10) : v;
      }
      default: {
        const t = v.trim();
        if (!isNumberLiteral(t)) return v;
        const num = Number(t);
        return isDate ? serialToIsoDate(num, ctx.date1904) : String(num);
      }
    }
  };

  const inSheetData = () => path[0] === "worksheet" && path[1] === "sheetData";

  scanXml(xml, {
    open(tag: Tag, depth) {
      path[depth] = tag.local;
      if (depth < 2 || !inSheetData()) return;
      if (depth === 2) {
        if (tag.local === "row") {
          nextCol = 1;
          rowCells = [];
          rowHasText = false;
        }
        return;
      }
      if (path[2] !== "row") return;
      if (depth === 3) {
        if (tag.local !== "c") return;
        if (++cells > MAX_CELLS) throw new ParseFailure("too_many_rows");
        const r = tag.attr("r", 16);
        if (r === undefined) {
          col = nextCol;
        } else {
          const ref = parseCellRef(r);
          if (!ref) corrupt();
          col = (ref as { col: number }).col;
        }
        nextCol = col + 1;
        const width = builder.width;
        skip = width > 0 ? col > width : false;
        type = tag.attr("t", 16) ?? "";
        const s = parseIndex(tag.attr("s", 16));
        isDate = s !== null && ctx.dateStyles[s] === true;
        vParts = [];
        tParts = [];
        vLength = tLength = 0;
        return;
      }
      if (path[3] !== "c" || skip) return;
      if (depth === 4) {
        inV = tag.local === "v";
      } else if (
        tag.local === "t" &&
        path[4] === "is" &&
        (depth === 5 || (depth === 6 && path[5] === "r"))
      ) {
        inT = true;
      }
    },
    close(local, depth) {
      if (depth < 2 || !inSheetData()) return;
      if (depth === 2) {
        if (local !== "row") return;
        if (rowHasText) {
          // Header: as wide as its last non-blank cell (at most MAX_COLUMNS); data: the header width.
          let width = builder.width;
          if (builder.headers === null) for (const [c] of rowCells) width = Math.max(width, c);
          const cellsOut = new Array<string>(width).fill("");
          for (const [c, text] of rowCells) cellsOut[c - 1] = text;
          builder.push(cellsOut);
        }
        rowCells = [];
        rowHasText = false;
        return;
      }
      if (path[2] !== "row") return;
      if (depth === 3) {
        if (local !== "c" || skip) return;
        const text = cellText();
        // A shared string's blankness was decided once; other text is physically in this cell.
        const blank = sharedIndex >= 0 ? ctx.shared.blank[sharedIndex] : isBlank(text);
        if (builder.headers === null) {
          // Before the header: only non-blank cells matter, and none may lie beyond MAX_COLUMNS.
          if (blank) return;
          if (col > MAX_COLUMNS) throw new ParseFailure("too_many_columns");
        } else if (text === "") {
          return;
        }
        rowCells.push([col, text]);
        if (!blank) rowHasText = true;
        return;
      }
      if (local === "v" && depth === 4) inV = false;
      else if (local === "t") inT = false;
    },
    text(src, start, end, cdata) {
      if (inV) vLength = collect(vParts, vLength, src, start, end, cdata);
      else if (inT) tLength = collect(tParts, tLength, src, start, end, cdata);
    },
  });
}

// ---------------------------------------------------------------------------------------------

/** Reads the first worksheet of an XLSX archive into the builder, inflating only the needed parts. */
export async function readXlsx(zip: JSZip, builder: TableBuilder): Promise<void> {
  const parts = await locateParts(zip);
  if (!parts) corrupt();
  const { sheet, date1904, sharedStrings, styles } = parts as WorkbookParts;
  let budget = XLSX_CAPS.total;
  const read = async (name: string) => {
    const raw = await readEntryCapped(zip, name, budget, XLSX_CAPS.entry);
    budget -= raw.length;
    return decodeXml(raw);
  };
  const shared = sharedStrings ? parseSharedStrings(await read(sharedStrings)) : { strings: [], blank: [] };
  const dateStyles = styles ? parseDateStyles(await read(styles)) : [];
  readSheet(await read(sheet), { shared, dateStyles, date1904 }, builder);
}
