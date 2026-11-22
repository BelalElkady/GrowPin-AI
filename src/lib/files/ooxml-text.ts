// Text of Word (.docx) and PowerPoint (.pptx) files, read straight from the XML parts with the
// linear tokenizer in xml-scan.ts (no DOM, no regular expressions over file content). Each part is
// inflated through readEntryCapped, so memory is bounded by the zip caps plus the collected text,
// and reading stops once MAX_OOXML_CHARS characters have been collected.
//
// Word: the main document part (body and tables; headers, footers and notes are not read). Text of
// w:t runs, a line break per paragraph and for w:br / w:cr, a tab for w:tab, table cells separated
// by tabs and rows by line breaks. Deleted text (w:delText, w:moveFrom) and field codes
// (w:instrText) are left out; hidden text is kept (it is still text the author wrote). Markup
// compatibility fallbacks (mc:Fallback) are skipped, so a text box is not read twice.
//
// PowerPoint: a:t runs of each slide, in slide-number order, a line break per paragraph and for
// a:br, slides separated by a blank line.

import JSZip from "jszip";
import { ScanFailure, scanXml, type XmlHandler, decodeText } from "./xml-scan";
import { decodeXml } from "./xlsx-reader";
import { assertDeclaredSizes, DOCUMENT_CAPS, readEntryCapped } from "./zip-guard";

// A little over the 1,000,000 characters process.ts keeps, so the cut there still decides.
export const MAX_OOXML_CHARS = 1_200_000;
export const MAX_SLIDES = 1000;
const MAX_RELS_BYTES = 1024 * 1024;

export class TooManySlides extends Error {}
class Enough extends Error {}

/** Collects text and stops the scan once enough is collected. */
class TextSink {
  parts: string[] = [];
  length = 0;
  push(s: string): void {
    if (s === "") return;
    this.parts.push(s);
    this.length += s.length;
    if (this.length >= MAX_OOXML_CHARS) throw new Enough();
  }
  /** Replaces a trailing `from` (if any) with `to`. */
  retail(from: string, to: string): void {
    const last = this.parts.length - 1;
    if (last >= 0 && this.parts[last] === from) this.parts[last] = to;
    else this.push(to);
  }
  text(): string {
    return this.parts.join("");
  }
}

// Runs a scan, treating "enough text" as a normal end.
function scanUpTo(xml: string, handler: XmlHandler): void {
  try {
    scanXml(xml, handler);
  } catch (e) {
    if (!(e instanceof Enough)) throw e;
  }
}

async function readPart(zip: JSZip, name: string, budget: { left: number }): Promise<string> {
  const raw = await readEntryCapped(zip, name, budget.left, DOCUMENT_CAPS.entry);
  budget.left -= raw.length;
  return decodeXml(raw);
}

// The officeDocument target in _rels/.rels (normally word/document.xml).
async function mainDocumentPath(zip: JSZip, budget: { left: number }): Promise<string> {
  const fallback = "word/document.xml";
  if (!zip.file("_rels/.rels")) return fallback;
  let target: string | undefined;
  scanXml(await readPart(zip, "_rels/.rels", { left: Math.min(budget.left, MAX_RELS_BYTES) }), {
    open(tag) {
      if (tag.local !== "Relationship" || target) return;
      if (tag.attr("Type", 512)?.endsWith("/officeDocument")) target = tag.attr("Target", 512);
    },
  });
  const path = target?.replace(/^\/+/, "");
  return path && zip.file(path) ? path : fallback;
}

export async function docxText(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  assertDeclaredSizes(zip, DOCUMENT_CAPS);
  const budget = { left: DOCUMENT_CAPS.total };
  const path = await mainDocumentPath(zip, budget);
  if (!zip.file(path)) throw new ScanFailure();
  const xml = await readPart(zip, path, budget);
  const sink = new TextSink();
  let inText = 0; // inside w:t (or m:t, a:t in drawings)
  let skip = 0; // inside deleted, moved-away or fallback content
  let inRun = 0;
  scanUpTo(xml, {
    open(tag) {
      const l = tag.local;
      if (l === "delText" || l === "instrText" || l === "moveFrom" || l === "Fallback") skip++;
      else if (l === "t") inText++;
      else if (l === "r") inRun++;
      else if (skip === 0 && inRun > 0) {
        if (l === "br" || l === "cr") sink.push("\n");
        else if (l === "tab") sink.push("\t");
        else if (l === "noBreakHyphen") sink.push("-");
      }
    },
    close(l) {
      if (l === "delText" || l === "instrText" || l === "moveFrom" || l === "Fallback") skip--;
      else if (l === "t") inText--;
      else if (l === "r") inRun--;
      else if (skip === 0) {
        if (l === "p") sink.push("\n");
        else if (l === "tc") sink.retail("\n", "\t");
        else if (l === "tr") sink.retail("\t", "\n");
      }
    },
    text(raw, start, end, cdata) {
      if (inText > 0 && skip === 0) sink.push(decodeText(raw, start, end, MAX_OOXML_CHARS, cdata));
    },
  });
  return sink.text();
}

export async function pptxText(bytes: Uint8Array): Promise<{ text: string; slides: number }> {
  const zip = await JSZip.loadAsync(bytes);
  assertDeclaredSizes(zip, DOCUMENT_CAPS);
  // Slides in file-number order (slide2 before slide10); entry names are short, so the pattern is cheap.
  const slides = Object.keys(zip.files)
    .map((name) => ({ name, n: /^ppt\/slides\/slide(\d{1,6})\.xml$/.exec(name)?.[1] }))
    .filter((s): s is { name: string; n: string } => s.n !== undefined)
    .map((s) => ({ name: s.name, n: Number(s.n) }))
    .sort((a, b) => a.n - b.n);
  if (slides.length === 0) throw new ScanFailure();
  if (slides.length > MAX_SLIDES) throw new TooManySlides();
  const budget = { left: DOCUMENT_CAPS.total };
  const sink = new TextSink();
  try {
    for (const [i, { name }] of slides.entries()) {
      if (i > 0) sink.push("\n");
      const xml = await readPart(zip, name, budget);
      let inText = 0;
      scanXml(xml, {
        open(tag) {
          if (tag.local === "t") inText++;
          else if (tag.local === "br") sink.push("\n");
        },
        close(l) {
          if (l === "t") inText--;
          else if (l === "p") sink.push("\n");
        },
        text(raw, start, end, cdata) {
          if (inText > 0) sink.push(decodeText(raw, start, end, MAX_OOXML_CHARS, cdata));
        },
      });
    }
  } catch (e) {
    if (!(e instanceof Enough)) throw e;
  }
  return { text: sink.text(), slides: slides.length };
}
