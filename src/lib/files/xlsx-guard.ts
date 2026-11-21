import type JSZip from "jszip";
import { attr, ScanFailure, scanStartTags, type Attribute } from "./xml-scan";
import { readEntryCapped } from "./zip-guard";

export const MAX_ROWS = 100_000;
export const MAX_COLUMNS = 500;
// rows x columns bound for the parsed table and for any range exceljs would expand.
export const MAX_CELLS = 2_000_000;

const MAX_RANGES_PER_ATTRIBUTE = 100;
const MAX_REF_DIGITS = 7;

export const SHEET_PATH = /^xl\/worksheets\/[^/]+\.xml$/;

const toText = (raw: Uint8Array) => Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString("latin1");

type CellRef = { col: number; row: number };

// Strictly A1-style: 1-3 capital letters then 1-7 digits, nothing else (no "$", spaces or entities).
function parseCellRef(s: string): CellRef | null {
  let i = 0;
  let col = 0;
  while (i < s.length && i < 3 && s.charCodeAt(i) >= 65 && s.charCodeAt(i) <= 90) col = col * 26 + (s.charCodeAt(i++) - 64);
  if (i === 0) return null;
  const digitsStart = i;
  let row = 0;
  while (i < s.length && s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) row = row * 10 + (s.charCodeAt(i++) - 48);
  if (i !== s.length || i - digitsStart < 1 || i - digitsStart > MAX_REF_DIGITS || row < 1) return null;
  return { col, row };
}

function parseInteger(s: string | undefined): number | null {
  if (s === undefined || s.length === 0 || s.length > 9) return null;
  let v = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return null;
    v = v * 10 + (c - 48);
  }
  return v;
}

// Space-separated A1 / A1:B2 ranges; returns the total area. Anything malformed or too big is corrupt.
function rangesArea(value: string): number {
  const parts = value.split(" ");
  if (parts.length > MAX_RANGES_PER_ATTRIBUTE) throw new ScanFailure("corrupt");
  let total = 0;
  for (const part of parts) {
    const [a, b, extra] = part.split(":");
    const start = parseCellRef(a);
    const end = b === undefined ? start : parseCellRef(b);
    if (!start || !end || extra !== undefined) throw new ScanFailure("corrupt");
    if (end.col < start.col || end.row < start.row) throw new ScanFailure("corrupt");
    // The same signal as a cell in a too-wide column, so a wide <dimension> reports the real cause.
    if (end.col > MAX_COLUMNS) throw new ScanFailure("too_many_columns");
    const area = (end.col - start.col + 1) * (end.row - start.row + 1);
    if (area > MAX_CELLS) throw new ScanFailure("corrupt");
    total += area;
  }
  return total;
}

// Vets a worksheet's XML before exceljs sees it: counts rows and cells from the tokenizer,
// requires every cell to carry a strict reference within the column and row caps, and bounds
// every range attribute exceljs would expand (merges, validations, column definitions...).
//
// Returns the sheet with relationship-dependent elements (tables, drawings, hyperlinks) renamed
// to unknown names: their parts are not carried over, and exceljs crashes on dangling ids.
const RELATION_ELEMENTS = new Set(["tablePart", "drawing", "legacyDrawing", "legacyDrawingHF", "picture", "hyperlink"]);

export function vetSheetXml(raw: Uint8Array): Uint8Array {
  let rows = 0;
  let cells = 0;
  let rangeArea = 0;
  const xml = toText(raw);
  const renames: number[] = [];
  scanStartTags(xml, (name, attrs: readonly Attribute[], pos) => {
    const local = name.slice(name.lastIndexOf(":") + 1);
    if (RELATION_ELEMENTS.has(local)) renames.push(pos + 1);
    if (local === "row") {
      if (++rows > MAX_ROWS + 1) throw new ScanFailure("too_many_rows");
      const r = attr(attrs, "r");
      if (r !== undefined) {
        const n = parseInteger(r);
        if (n === null || n < 1) throw new ScanFailure("corrupt");
        if (n > MAX_ROWS + 1) throw new ScanFailure("too_many_rows");
      }
    } else if (local === "c") {
      if (++cells > MAX_CELLS) throw new ScanFailure("too_many_rows");
      const ref = parseCellRef(attr(attrs, "r") ?? "");
      if (!ref) throw new ScanFailure("corrupt");
      if (ref.col > MAX_COLUMNS) throw new ScanFailure("too_many_columns");
      if (ref.row > MAX_ROWS + 1) throw new ScanFailure("too_many_rows");
    } else if (local === "col") {
      const min = parseInteger(attr(attrs, "min"));
      const max = parseInteger(attr(attrs, "max"));
      if (min === null || max === null || min < 1 || max < min) throw new ScanFailure("corrupt");
      if (max > MAX_COLUMNS) throw new ScanFailure("too_many_columns");
    }
    for (const key of ["ref", "sqref"]) {
      const value = attr(attrs, key);
      if (value === undefined) continue;
      rangeArea += rangesArea(value);
      if (rangeArea > MAX_CELLS) throw new ScanFailure("corrupt");
    }
  });
  if (renames.length === 0) return raw;
  const out: string[] = [];
  let last = 0;
  for (const at of renames) {
    out.push(xml.slice(last, at), "x");
    last = at;
  }
  out.push(xml.slice(last));
  return Buffer.from(out.join(""), "latin1");
}

export type SheetInfo = { path: string; name: string; rid: string; date1904: boolean };

// Attribute names such as r:id carry a namespace prefix.
const relId = (attrs: readonly Attribute[]) => attrs.find((a) => a[0].endsWith(":id"))?.[1];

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
export async function locateFirstSheet(zip: JSZip): Promise<SheetInfo | null> {
  const sheets = Object.keys(zip.files).filter((n) => SHEET_PATH.test(n));
  const fallback = (): SheetInfo | null => {
    const num = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? Infinity);
    const path = [...sheets].sort((a, b) => num(a) - num(b))[0];
    return path ? { path, name: "Sheet1", rid: "rId1", date1904: false } : null;
  };
  try {
    const text = async (name: string) => toText(await readEntryCapped(zip, name, 2 * 1024 * 1024, 2 * 1024 * 1024));
    let first: { name: string; rid: string } | null = null;
    let date1904 = false;
    scanStartTags(await text("xl/workbook.xml"), (name, attrs) => {
      if (name === "sheet" && first === null) {
        const rid = relId(attrs);
        if (rid !== undefined) first = { name: attr(attrs, "name") ?? "Sheet1", rid };
      } else if (name === "workbookPr") {
        date1904 = attr(attrs, "date1904") === "1" || attr(attrs, "date1904") === "true";
      }
    });
    const chosen = first as { name: string; rid: string } | null;
    if (!chosen) return fallback();
    let path: string | null = null;
    scanStartTags(await text("xl/_rels/workbook.xml.rels"), (name, attrs) => {
      const target = attr(attrs, "Target");
      if (name === "Relationship" && path === null && attr(attrs, "Id") === chosen.rid && target !== undefined) {
        const resolved = resolveTarget(target);
        if (sheets.includes(resolved)) path = resolved;
      }
    });
    return path ? { path, name: chosen.name, rid: chosen.rid, date1904 } : fallback();
  } catch {
    return fallback();
  }
}

const esc = (s: string) => s.replace(/"/g, "&quot;");

// Fresh workbook.xml and rels naming only the chosen sheet, so definedNames, other sheets and
// anything else exceljs would expand never reach it.
export function minimalWorkbookParts(info: SheetInfo): { workbook: Uint8Array; rels: Uint8Array } {
  const enc = new TextEncoder();
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pr = info.date1904 ? '<workbookPr date1904="1"/>' : "";
  return {
    workbook: enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${ns}" xmlns:r="${rns}">${pr}<sheets><sheet name="${esc(info.name)}" sheetId="1" r:id="${esc(info.rid)}"/></sheets></workbook>`,
    ),
    rels: enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${esc(info.rid)}" Type="${rns}/worksheet" Target="${info.path.slice("xl/".length)}"/></Relationships>`,
    ),
  };
}

// Only these parts are handed to exceljs: no drawings, tables, comments or pivots.
export const KEPT_PARTS = new Set([
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/styles.xml",
  "xl/sharedStrings.xml",
]);
