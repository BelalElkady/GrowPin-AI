// Picks the text encoding of a fetched page: a byte-order mark wins, then the Content-Type header
// charset, then a charset declared in the first 1024 bytes (<meta charset> or http-equiv
// Content-Type), then UTF-8. Unknown labels never throw; they fall through to the next source.

const SNIFF_BYTES = 1024;

function decoderOrNull(label: string): TextDecoder | null {
  try {
    return new TextDecoder(label);
  } catch {
    return null;
  }
}

const isStop = (c: string) =>
  c === " " || c === "\t" || c === "\n" || c === "\r" || c === '"' || c === "'" || c === ";" || c === "/" || c === ">";

// Linear scan for every "charset" token; returns the first value that names a supported encoding.
function sniffMetaLabel(head: string): string | null {
  const lower = head.toLowerCase();
  let from = 0;
  for (;;) {
    const at = lower.indexOf("charset", from);
    if (at === -1) return null;
    from = at + 7;
    let j = from;
    while (j < lower.length && (lower[j] === " " || lower[j] === "\t" || lower[j] === "\n" || lower[j] === "\r")) j++;
    if (lower[j] !== "=") continue;
    j++;
    while (j < lower.length && (lower[j] === " " || lower[j] === "\t" || lower[j] === "\n" || lower[j] === "\r")) j++;
    if (lower[j] === '"' || lower[j] === "'") j++;
    const start = j;
    while (j < lower.length && !isStop(lower[j])) j++;
    const label = lower.slice(start, j);
    if (label === "" || !/^[a-z0-9_.:-]+$/.test(label)) continue;
    const dec = decoderOrNull(label);
    if (!dec) continue;
    // A meta declaration cannot sensibly announce UTF-16 for bytes that were readable as ASCII.
    if (dec.encoding.startsWith("utf-16")) return "utf-8";
    return label;
  }
}

/** Decodes bytes that start with a UTF-8, UTF-16LE or UTF-16BE byte-order mark (without it); null without one. */
export function decodeWithBom(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  return null;
}

export function decodeBody(bytes: Uint8Array, contentType: string): string {
  const withBom = decodeWithBom(bytes);
  if (withBom !== null) return withBom;
  const header = /charset\s*=\s*"?([\w.:-]+)"?/i.exec(contentType)?.[1];
  const fromHeader = header ? decoderOrNull(header) : null;
  if (fromHeader) return fromHeader.decode(bytes);
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, SNIFF_BYTES));
  const meta = sniffMetaLabel(head);
  return (meta ? decoderOrNull(meta) : null)?.decode(bytes) ?? new TextDecoder("utf-8").decode(bytes);
}
