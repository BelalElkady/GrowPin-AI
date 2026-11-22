import JSZip from "jszip";

// Office files are zips, so a ~25 MB upload can inflate to gigabytes and OOM the function.
// These helpers bound the inflated size before the readers (ooxml-text.ts, xlsx-reader.ts) see a part:
// declared sizes are checked first, and each part the readers need is inflated through a capped stream.
export const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
// XLSX: 25 MB per entry, 60 MB for the whole archive (declared sizes of every entry; only the parts
// the reader needs are ever inflated).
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

/** An entry over its size cap (declared or while inflating): a size problem, not damage. */
export class EntryTooLarge extends Error {
  constructor(readonly entry: string) {
    super("entry too large");
  }
}

// Rejects zip bombs from the declared sizes, before anything is inflated.
export function assertDeclaredSizes(zip: JSZip, caps: ZipCaps = DOCUMENT_CAPS): void {
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const size = (entry as unknown as SizedEntry)._data?.uncompressedSize;
    if (typeof size !== "number" || !Number.isFinite(size) || size < 0) throw new Error("unknown size");
    if (size > caps.entry) throw new EntryTooLarge(entry.name);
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
          reject(new EntryTooLarge(name));
          return;
        }
        chunks.push(chunk);
      })
      .on("error", reject)
      .on("end", () => resolve(Buffer.concat(chunks)));
    stream.resume();
  });
}
