// The agency's logo as the deck needs it: its bytes and its size, so it keeps its shape. PNG and
// JPEG only; older PowerPoint versions cannot show WebP, and the cover then carries the name alone.
import { detectLogo } from "@/lib/brand/validate";
import type { DeckLogo } from "./deck";

function pngSize(b: Uint8Array) {
  if (b.length < 24) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

// Walks the JPEG segments to the first frame header, which holds the size.
function jpgSize(b: Uint8Array) {
  let i = 2;
  while (i + 9 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}

export function deckLogo(bytes: Uint8Array): DeckLogo | null {
  const ext = detectLogo(bytes);
  const size = ext === "png" ? pngSize(bytes) : ext === "jpg" ? jpgSize(bytes) : null;
  if (!size || size.width <= 0 || size.height <= 0) return null;
  const type = ext === "png" ? "image/png" : "image/jpeg";
  return { data: `${type};base64,${Buffer.from(bytes).toString("base64")}`, ...size };
}
