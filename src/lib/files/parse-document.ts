import JSZip from "jszip";
import mammoth from "mammoth";
import { extractText } from "unpdf";

export type ParseResult =
  | { ok: true; text: string; pages: number | null }
  | { ok: false; error: "no_text" | "corrupt" };

const MAX_SLIDES = 1000;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

// jszip ships no types for internalStream.
type EntryStream = {
  on(event: "data", cb: (chunk: Uint8Array) => void): EntryStream;
  on(event: "error", cb: (err: Error) => void): EntryStream;
  on(event: "end", cb: () => void): EntryStream;
  pause(): EntryStream;
  resume(): EntryStream;
};
type StreamableEntry = { internalStream(type: "uint8array"): EntryStream };

type SizedEntry = { _data?: { uncompressedSize?: unknown } };

// Rejects zip bombs from the declared sizes, before anything is inflated.
function assertDeclaredSizes(zip: JSZip): void {
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const size = (entry as unknown as SizedEntry)._data?.uncompressedSize;
    if (typeof size !== "number" || !Number.isFinite(size) || size < 0) throw new Error("unknown size");
    if (size > MAX_ENTRY_BYTES) throw new Error("entry too large");
    total += size;
    if (total > MAX_TOTAL_BYTES) throw new Error("archive too large");
  }
}

// Declared sizes can be forged, so also count the bytes as they inflate and abort early.
function readEntryCapped(zip: JSZip, name: string, budget: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let seen = 0;
    const stream = (zip.file(name) as unknown as StreamableEntry).internalStream("uint8array");
    stream
      .on("data", (chunk) => {
        seen += chunk.length;
        if (seen > Math.min(MAX_ENTRY_BYTES, budget)) {
          stream.pause();
          reject(new Error("inflated entry too large"));
          return;
        }
        chunks.push(chunk);
      })
      .on("error", reject)
      .on("end", () => resolve(Buffer.concat(chunks)));
    stream.resume();
  });
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, "&");
}

async function parsePdf(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  // pdfjs may transfer the buffer to its worker, so hand it a copy.
  const { totalPages, text } = await extractText(new Uint8Array(bytes), { mergePages: false });
  return { text: text.join("\n"), pages: totalPages };
}

async function parseDocx(bytes: Uint8Array): Promise<{ text: string; pages: null }> {
  const zip = await JSZip.loadAsync(bytes);
  assertDeclaredSizes(zip);
  // Declared sizes can be forged and mammoth inflates without a limit, so rebuild the
  // archive from entries verified through the capped stream and give mammoth only that.
  const verified = new JSZip();
  let remaining = MAX_TOTAL_BYTES;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const raw = await readEntryCapped(zip, name, remaining);
    remaining -= raw.length;
    verified.file(name, raw);
  }
  const rebuilt = await verified.generateAsync({ type: "uint8array" });
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(rebuilt) });
  return { text: value, pages: null };
}

async function parsePptx(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const zip = await JSZip.loadAsync(bytes);
  assertDeclaredSizes(zip);
  const slides = Object.keys(zip.files)
    .map((name) => ({ name, n: /^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1] }))
    .filter((s): s is { name: string; n: string } => s.n !== undefined)
    .map((s) => ({ name: s.name, n: Number(s.n) }))
    .sort((a, b) => a.n - b.n);
  if (slides.length === 0 || slides.length > MAX_SLIDES) throw new Error("no slides");
  const parts: string[] = [];
  let remaining = MAX_TOTAL_BYTES;
  for (const { name } of slides) {
    const raw = await readEntryCapped(zip, name, remaining);
    remaining -= raw.length;
    const xml = new TextDecoder("utf-8").decode(raw);
    const runs = [...xml.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => decodeXml(m[1]));
    parts.push(runs.join(" "));
  }
  return { text: parts.join("\n\n"), pages: slides.length };
}

function parseTxt(bytes: Uint8Array): { text: string; pages: null } {
  // ignoreBOM: false (default) makes the decoder strip a leading BOM.
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(bytes), pages: null };
}

export async function extractDocumentText(
  bytes: Uint8Array,
  ext: "pdf" | "docx" | "pptx" | "txt",
): Promise<ParseResult> {
  try {
    const parsed =
      ext === "pdf"
        ? await parsePdf(bytes)
        : ext === "docx"
          ? await parseDocx(bytes)
          : ext === "pptx"
            ? await parsePptx(bytes)
            : parseTxt(bytes);
    const text = parsed.text.trim();
    if (text === "") return { ok: false, error: "no_text" };
    return { ok: true, text, pages: parsed.pages };
  } catch {
    return { ok: false, error: "corrupt" };
  }
}
