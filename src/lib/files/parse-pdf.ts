import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createLimiter } from "./limiter";
import { scanPdf } from "./pdf-scan";

// Bounds for reading a PDF, on top of the stream budget in pdf-scan.ts.
export const MAX_PDF_PAGES = 500;
export const PDF_TIME_BUDGET_MS = 10_000;
// A little over the 1,000,000 characters process.ts keeps, so the cut there still decides.
export const MAX_PDF_CHARS = 1_200_000;
// The reader process: its JS heap is capped, so a heap bomb inside pdf.js (a huge CMap range, a
// CID width range over billions of codes, ...) ends that process, never the server. Memory outside
// the heap (typed arrays, where pdf.js keeps decoded streams) is bounded twice: pdf-scan.ts measures
// it before the process starts, and inside the process every large typed-array allocation is
// checked against READER_BUFFERS_MB of live buffers (the reader stops with `unsupported` past it).
export const READER_HEAP_MB = 128;
export const READER_BUFFERS_MB = 160;
// At most this many reader processes run at once in one server process (each can use up to ~340 MB:
// 10 hostile files at once measured 2.9 GB). Others wait their turn; a file that cannot get a slot
// within READER_QUEUE_WAIT_MS, or arrives when READER_QUEUE_MAX files already wait, ends `unsupported`.
export const MAX_CONCURRENT_READERS = 2;
export const READER_QUEUE_MAX = 20;
export const READER_QUEUE_WAIT_MS = 25_000;
export const pdfReaders = createLimiter(MAX_CONCURRENT_READERS, READER_QUEUE_MAX);
// Extra wall-clock time for the reader process to start and load pdf.js.
const STARTUP_MS = 5_000;
// The reader's JSON answer: the text (at most MAX_PDF_CHARS UTF-16 units) plus a little framing.
const MAX_ANSWER_BYTES = MAX_PDF_CHARS * 3 + 4096;

export type PdfText =
  | { ok: true; text: string; pages: number }
  | { ok: false; error: "corrupt" | "unsupported" };

// Runs in the reader process (node --input-type=module -e). argv[1] is pdf.js's file URL, the
// limits follow; the PDF arrives on stdin and one JSON line leaves on stdout.
export const READER_SOURCE = `
import { writeSync } from "node:fs";
const [url, maxPages, budgetMs, maxChars, buffersMb] = process.argv.slice(1);
const quiet = () => {};
console.log = console.info = console.warn = console.error = console.debug = quiet;
const done = (r) => process.stdout.write(JSON.stringify({ ...r, maxRssKb: process.resourceUsage().maxRSS }), () => process.exit(0));
// Native decompression would bypass the guard below: pdf.js then uses its own (guarded) decoders.
delete globalThis.DecompressionStream;
delete globalThis.CompressionStream;
const limit = Number(buffersMb) * 1048576;
const over = (bytes) => process.memoryUsage().arrayBuffers + bytes > limit;
for (const name of ["ArrayBuffer", "SharedArrayBuffer", "Uint8Array", "Uint8ClampedArray", "Int8Array", "Uint16Array",
  "Int16Array", "Uint32Array", "Int32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array"]) {
  const Original = globalThis[name];
  if (!Original) continue;
  const per = Original.BYTES_PER_ELEMENT ?? 1;
  globalThis[name] = new Proxy(Original, {
    construct(target, args, newTarget) {
      const bytes = typeof args[0] === "number" ? args[0] * per : 0;
      if (bytes >= 1048576 && over(bytes)) {
        globalThis.gc();
        if (over(bytes)) {
          writeSync(1, JSON.stringify({ ok: false, error: "unsupported", maxRssKb: process.resourceUsage().maxRSS }));
          process.exit(0);
        }
      }
      return Reflect.construct(target, args, newTarget);
    },
  });
}
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const data = new Uint8Array(Buffer.concat(chunks));
const deadline = Date.now() + Number(budgetMs);
let task;
try {
  const { getDocument } = await import(url);
  task = getDocument({
    data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, useWasm: false,
    useWorkerFetch: false, isImageDecoderSupported: false, isOffscreenCanvasSupported: false,
    enableXfa: false, disableAutoFetch: true, disableRange: true, disableStream: true,
    maxImageSize: 0, verbosity: 0,
  });
  const doc = await task.promise;
  const pages = doc.numPages;
  if (!Number.isInteger(pages) || pages < 1 || pages > Number(maxPages)) done({ ok: false, error: "unsupported" });
  else {
    const parts = [];
    let chars = 0;
    for (let n = 1; n <= pages && chars < Number(maxChars); n++) {
      if (Date.now() > deadline) throw new Error("time");
      const page = await doc.getPage(n);
      const reader = page.streamTextContent().getReader();
      let text = "";
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        for (const item of value.items) {
          if (typeof item.str !== "string") continue;
          text += item.str + (item.hasEOL ? "\\n" : "");
          chars += Math.max(1, item.str.length);
        }
        if (chars >= Number(maxChars)) { try { await reader.cancel(new Error("enough")); } catch {} break; }
        if (Date.now() > deadline) throw new Error("time");
      }
      parts.push(text);
      page.cleanup();
    }
    done({ ok: true, text: parts.join("\\n"), pages });
  }
} catch (e) {
  done({ ok: false, error: e && e.message === "time" ? "unsupported" : "corrupt" });
}
`;

function pdfjsUrl(): string {
  // Resolved at run time from the app's node_modules (next.config.ts traces the file).
  const require = createRequire(path.join(process.cwd(), "package.json"));
  return pathToFileURL(path.join(path.dirname(require.resolve("unpdf")), "pdfjs.mjs")).href;
}

function runReader(bytes: Uint8Array, budgetMs: number): Promise<PdfText & { maxRssKb?: number }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        `--max-old-space-size=${READER_HEAP_MB}`,
        "--max-semi-space-size=8",
        "--expose-gc",
        "--disallow-code-generation-from-strings",
        "--input-type=module",
        "-e",
        READER_SOURCE,
        pdfjsUrl(),
        String(MAX_PDF_PAGES),
        String(budgetMs),
        String(MAX_PDF_CHARS),
        String(READER_BUFFERS_MB),
      ],
      // No secrets reach the reader: only what Node needs to start on Windows.
      { stdio: ["pipe", "pipe", "ignore"], env: (process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) as NodeJS.ProcessEnv, windowsHide: true },
    );
    const out: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (r: PdfText & { maxRssKb?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "unsupported" }), budgetMs + STARTUP_MS);
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_ANSWER_BYTES) finish({ ok: false, error: "unsupported" });
      else out.push(c);
    });
    child.stdin.on("error", () => {}); // the reader may exit before reading everything
    child.on("error", () => finish({ ok: false, error: "corrupt" }));
    child.on("close", (code) => {
      if (code !== 0) return finish({ ok: false, error: "unsupported" }); // out of memory or killed
      try {
        const r = JSON.parse(Buffer.concat(out).toString("utf8")) as PdfText & { maxRssKb?: number };
        if (r.ok && typeof r.text === "string" && Number.isInteger(r.pages)) return finish(r);
        finish({ ok: false, error: r.ok === false && r.error === "unsupported" ? "unsupported" : "corrupt" });
      } catch {
        finish({ ok: false, error: "corrupt" });
      }
    });
    child.stdin.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  });
}

/**
 * Text of an untrusted PDF. Four layers, so no single one has to be perfect:
 * 1. pdf-scan.ts decodes every stream pdf.js could decode, under a size budget, before pdf.js runs;
 * 2. pdf.js runs in a separate Node process with a capped heap and no secrets in its environment;
 * 3. the page count is checked before any page is read, and pages are read one at a time against a
 *    wall-clock budget (checked between pages and text chunks), with a cap on collected text;
 * 4. the server kills the reader process once the budget (plus start-up time) is spent.
 */
export async function extractPdfText(bytes: Uint8Array, budgetMs = PDF_TIME_BUDGET_MS): Promise<PdfText> {
  const scanned = scanPdf(bytes);
  if (!scanned.ok) return { ok: false, error: "unsupported" };
  const slot = await pdfReaders.run(() => runReader(scanned.bytes, budgetMs), READER_QUEUE_WAIT_MS);
  if (!slot.ran) return { ok: false, error: "unsupported" };
  const r = slot.value;
  return r.ok ? { ok: true, text: r.text, pages: r.pages } : { ok: false, error: r.error };
}
