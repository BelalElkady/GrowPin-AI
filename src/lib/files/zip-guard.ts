import JSZip from "jszip";

// Office files are zips, so a ~25 MB upload can inflate to gigabytes and OOM the function.
// These helpers bound the inflated size before any parser (mammoth, exceljs) sees the archive.
export const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
// exceljs expands sheet XML into cell objects (many times the XML size), so XLSX caps stay
// small enough for a ~1 GB serverless function: 25 MB per entry, 60 MB for the whole archive.
export const MAX_XLSX_ENTRY_BYTES = 25 * 1024 * 1024;
export const MAX_XLSX_TOTAL_BYTES = 60 * 1024 * 1024;

export type ZipCaps = { entry: number; total: number };
export const DOCUMENT_CAPS: ZipCaps = { entry: MAX_ENTRY_BYTES, total: MAX_TOTAL_BYTES };
export const XLSX_CAPS: ZipCaps = { entry: MAX_XLSX_ENTRY_BYTES, total: MAX_XLSX_TOTAL_BYTES };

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
export function assertDeclaredSizes(zip: JSZip, caps: ZipCaps = DOCUMENT_CAPS): void {
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const size = (entry as unknown as SizedEntry)._data?.uncompressedSize;
    if (typeof size !== "number" || !Number.isFinite(size) || size < 0) throw new Error("unknown size");
    if (size > caps.entry) throw new Error("entry too large");
    total += size;
    if (total > caps.total) throw new Error("archive too large");
  }
}

// Declared sizes can be forged, so also count the bytes as they inflate and abort early.
export function readEntryCapped(
  zip: JSZip,
  name: string,
  budget: number,
  entryCap: number = MAX_ENTRY_BYTES,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let seen = 0;
    const stream = (zip.file(name) as unknown as StreamableEntry).internalStream("uint8array");
    stream
      .on("data", (chunk) => {
        seen += chunk.length;
        if (seen > Math.min(entryCap, budget)) {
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

export type RebuildOptions = {
  caps?: ZipCaps;
  // Chooses which entries are carried over (skipped entries are never inflated) and may add
  // synthesised entries.
  select?: (zip: JSZip) => Promise<{ keep: (name: string) => boolean; extra?: Record<string, Uint8Array> }>;
  // Sees each verified entry, so callers can vet it before the parser starts; a returned array replaces the entry.
  onEntry?: (name: string, raw: Uint8Array) => Uint8Array | void;
};

// Pre-scans declared sizes, streams every kept entry through the capped reader with a shared
// budget, and returns a clean archive that is safe to hand to an unbounded parser.
export async function rebuildVerifiedZip(bytes: Uint8Array, options: RebuildOptions = {}): Promise<Uint8Array> {
  const caps = options.caps ?? DOCUMENT_CAPS;
  const zip = await JSZip.loadAsync(bytes);
  assertDeclaredSizes(zip, caps);
  const selection = options.select ? await options.select(zip) : { keep: () => true };
  const keep = selection.keep;
  const verified = new JSZip();
  for (const [name, raw] of Object.entries(selection.extra ?? {})) verified.file(name, raw);
  let remaining = caps.total;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !keep(name)) continue;
    const raw = await readEntryCapped(zip, name, remaining, caps.entry);
    remaining -= raw.length;
    verified.file(name, options.onEntry?.(name, raw) ?? raw);
  }
  return verified.generateAsync({ type: "uint8array" });
}
