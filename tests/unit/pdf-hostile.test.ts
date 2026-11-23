import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractPdfText, MAX_PDF_PAGES } from "@/lib/files/parse-pdf";
import { MAX_STREAM_DECODED_BYTES, scanPdf } from "@/lib/files/pdf-scan";
import { processDocumentBytes } from "@/lib/files/process";
import {
  ascii85,
  buildPdf,
  contentPdf,
  encryptedPdf,
  flateBomb,
  HELVETICA,
  lzwBomb,
  onePage,
  pagesPdf,
  runLengthBomb,
  sharedContentPages,
  stream,
  textContent,
} from "./fixtures/make-pdfs";

const PATH = "00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/x.pdf";
const L = (s: string) => Buffer.from(s, "latin1");

// Each case must end quickly and leave this (server) process's memory alone.
// Shared CI machines are several times slower than a dev machine, so the time bound gets headroom
// there (GitHub sets CI). The reader enforces its own budget either way; the memory bound is unchanged.
const SLACK = process.env.CI ? 3 : 1;

async function bounded<T>(run: () => Promise<T>, ms = 3000): Promise<T> {
  const before = process.memoryUsage();
  const t0 = performance.now();
  const out = await run();
  const after = process.memoryUsage();
  expect(performance.now() - t0).toBeLessThan(ms * SLACK);
  expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(200 * 1024 * 1024);
  return out;
}

describe("PDF reading stays bounded", () => {
  it("reads ordinary PDFs: text in page order and the page count", async () => {
    const r = await extractPdfText(pagesPdf(["First page", "Second page", "Third page"]));
    expect(r).toEqual({ ok: true, pages: 3, text: "First page\nSecond page\nThird page" });
  });

  it("reads Arabic text through a ToUnicode CMap", async () => {
    // PDFs store right-to-left glyphs in visual order; pdf.js returns them in reading order.
    const word = "مرحبا بالعالم";
    const visual = [...word].reverse();
    const uniq = [...new Set(visual)];
    const code = (c: string) => (uniq.indexOf(c) + 1).toString(16).padStart(4, "0");
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange ${uniq.length} beginbfchar ${uniq.map((c) => `<${code(c)}> <${c.codePointAt(0)!.toString(16).padStart(4, "0")}>`).join(" ")} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const pdf = buildPdf([
      ...onePage(),
      stream("/Filter /FlateDecode", zlib.deflateSync(L(`BT /F1 12 Tf 10 10 Td <${visual.map(code).join("")}> Tj ET`))),
      "<< /Type /Font /Subtype /Type0 /BaseFont /T /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>",
      "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /T /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>",
      stream("/Filter /FlateDecode", zlib.deflateSync(L(cmap))),
    ]);
    const r = await extractPdfText(pdf);
    expect(r).toMatchObject({ ok: true, pages: 1 });
    expect(r.ok && r.text).toContain("مرحبا");
  });

  it("refuses 20,000 pages sharing one content stream before reading any page", async () => {
    const pdf = sharedContentPages(20_000);
    expect(await bounded(() => processDocumentBytes(pdf, PATH))).toEqual({ kind: "fail", code: "unsupported" });
  });

  it(`reads ${MAX_PDF_PAGES} pages but not one more`, async () => {
    expect(await extractPdfText(sharedContentPages(MAX_PDF_PAGES + 1))).toEqual({ ok: false, error: "unsupported" });
    expect(await extractPdfText(sharedContentPages(MAX_PDF_PAGES))).toMatchObject({ ok: true, pages: MAX_PDF_PAGES });
  });

  it("refuses a Flate bomb (1 GiB from 1 MB, indirect /Length) before pdf.js inflates it", async () => {
    const data = flateBomb(1024);
    const pdf = buildPdf([
      ...onePage(),
      Buffer.concat([L("<< /Filter /FlateDecode /Length 6 0 R >>\nstream\n"), data, L("\nendstream")]),
      HELVETICA,
      String(data.length),
    ]);
    expect(scanPdf(pdf)).toEqual({ ok: false, reason: "decoded size" });
    expect(await bounded(() => processDocumentBytes(pdf, PATH))).toEqual({ kind: "fail", code: "unsupported" });
  });

  it.each([
    ["an ASCII85 + Flate chain", "/Filter [/ASCII85Decode /FlateDecode]", () => ascii85(flateBomb(256))],
    ["a double Flate chain", "/Filter [/FlateDecode /FlateDecode]", () => zlib.deflateSync(flateBomb(256))],
    ["an escaped filter name", "/Fil#74er /Fl#61teDecode", () => flateBomb(256)],
    ["the /F and /Fl abbreviations", "/F /Fl", () => flateBomb(256)],
    ["a lying direct /Length", "/Filter /FlateDecode /Length 10", () => flateBomb(256)],
    ["LZW", "/Filter /LZWDecode", () => lzwBomb(20_000)],
    ["RunLength", "/Filter /RunLengthDecode", () => runLengthBomb(300_000)],
  ])("refuses a bomb through %s", async (_, dict, data) => {
    const pdf = contentPdf(dict, data());
    expect(scanPdf(pdf)).toEqual({ ok: false, reason: "decoded size" });
  });

  it("measures decoders exactly up to the per-stream cap", () => {
    const fits = contentPdf("/Filter /FlateDecode", zlib.deflateSync(Buffer.alloc(MAX_STREAM_DECODED_BYTES - 64, 0x20)));
    expect(scanPdf(fits).ok).toBe(true);
  });

  it("refuses a stream hidden inside an object stream", () => {
    const bomb = flateBomb(64);
    const inner = Buffer.concat([L(`<< /Filter /FlateDecode /Length ${bomb.length} >>stream\n`), bomb, L("\nendstream")]);
    const objstm = stream("/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode", zlib.deflateSync(Buffer.concat([L("4 0 "), inner])));
    expect(scanPdf(buildPdf([...onePage(), "null", HELVETICA, objstm]))).toEqual({ ok: false, reason: "stream inside a stream" });
  });

  it("refuses a stream that no object header leads to", () => {
    // "junk" ends the parse that starts after the previous "endobj", so nothing reaches this dictionary.
    const stray = Buffer.concat([L("junk << /Filter /FlateDecode >>\nstream\n"), flateBomb(64), L("\nendstream\n")]);
    const pdf = buildPdf([...onePage(), stream("", textContent("hi")), HELVETICA], "", stray);
    expect(scanPdf(pdf)).toEqual({ ok: false, reason: "unaccounted stream" });
  });

  it("refuses indirect filters and oversized predictor rows", () => {
    expect(scanPdf(contentPdf("/Filter 9 0 R", flateBomb(1)))).toEqual({ ok: false, reason: "indirect filter value" });
    const huge = "/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 1000000000 /Colors 4 >>";
    expect(scanPdf(contentPdf(huge, zlib.deflateSync(textContent("x"))))).toEqual({ ok: false, reason: "predictor row" });
  });

  it("never lets pdf.js run image decoders, and does not decode images at all", async () => {
    const ccitt = contentPdf("/Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 10000000 /Rows 100000 >>", Buffer.alloc(100_000, 0xff));
    const scanned = scanPdf(ccitt);
    expect(scanned.ok && Buffer.from(scanned.bytes).includes(L("/XXXXXXXXXXXXXX"))).toBe(true);
    await bounded(() => processDocumentBytes(ccitt, PATH));
    // An image-labelled Flate bomb used as page content: its filter is renamed, so pdf.js reads raw bytes.
    const labelled = contentPdf("/Subtype /Image /Filter /FlateDecode", flateBomb(1024));
    expect(scanPdf(labelled).ok).toBe(true);
    expect(await bounded(() => processDocumentBytes(labelled, PATH))).toMatchObject({ kind: "fail" });
  });

  it("survives heap bombs inside pdf.js: a CMap range of 16M codes and a CID width range", async () => {
    const cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <000000> <FFFFFF> endcodespacerange 1 beginbfrange <000000> <FFFFFE> <0041> endbfrange endcmap end end";
    const cmapPdf = buildPdf([...onePage(), stream("", textContent("a")), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>", stream("", L(cmap))]);
    expect(await bounded(() => processDocumentBytes(cmapPdf, PATH), 5000)).toEqual({ kind: "fail", code: "unsupported" });
    const widths = buildPdf([
      ...onePage(),
      stream("", L("BT /F1 12 Tf <0001> Tj ET")),
      "<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts [6 0 R] >>",
      "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /W [0 2000000000 500] >>",
    ]);
    expect(await bounded(() => processDocumentBytes(widths, PATH))).toEqual({ kind: "fail", code: "unsupported" });
    // Two heavy reads in one test; CI machines are slower than a dev machine, so the test's own
    // limit is generous while each read keeps its own bound above.
  }, 30_000);

  it("reads an encrypted (empty user password) PDF, and bounds an encrypted bomb in the reader", async () => {
    expect(await extractPdfText(encryptedPdf("", textContent("secret text")))).toEqual({ ok: true, pages: 1, text: "secret text" });
    const bomb = encryptedPdf("/Filter /FlateDecode", flateBomb(1024));
    expect(scanPdf(bomb).ok).toBe(true); // encrypted data cannot be measured up front
    expect(await bounded(() => processDocumentBytes(bomb, PATH))).toEqual({ kind: "fail", code: "unsupported" });
  });

  it("handles many tiny objects and loops in the page tree and xref", async () => {
    const tiny = buildPdf([...onePage(), stream("", textContent("ok")), HELVETICA, ...Array<string>(200_000).fill("1")]);
    expect(await bounded(() => processDocumentBytes(tiny, PATH))).toMatchObject({ kind: "finish", text: "ok", pages: 1 });
    const loop = buildPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [2 0 R 3 0 R] /Count 2 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      stream("", textContent("loop")),
      HELVETICA,
    ]);
    const s = loop.toString("latin1");
    const selfPrev = L(s.replace("/Root 1 0 R", `/Root 1 0 R /Prev ${/startxref\n(\d+)/.exec(s)![1]}`));
    await bounded(() => processDocumentBytes(selfPrev, PATH));
  });

  it("stops at the wall-clock budget", async () => {
    expect(await extractPdfText(pagesPdf(["a", "b"]), 0)).toEqual({ ok: false, error: "unsupported" });
  });
});
