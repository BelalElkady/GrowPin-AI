// What a file on a post is, decided by its first bytes and never by its name or the type the
// browser states. Pure: the browser, the website's server and the worker all use it.

export const WORK_FILE_MAX_BYTES = 52_428_800;
export const WORK_FILES_PER_POST = 10;
// How much of a file is enough to tell what it is.
export const SNIFF_BYTES = 4096;
export const WORK_FILE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "application/pdf"] as const;

export type SniffedFile = { mime: (typeof WORK_FILE_TYPES)[number]; ext: "png" | "jpg" | "webp" | "gif" | "mp4" | "pdf" };

const MP4_BRANDS = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "avc1", "M4V ", "M4VH", "M4VP", "MSNV", "dash"]);

const text = (head: Uint8Array, from: number, to: number) => String.fromCharCode(...head.subarray(from, to));

// The major brand of an ISO media file (MP4, MOV, HEIC, ...), or null for anything else.
const brand = (head: Uint8Array) => (head.length >= 12 && text(head, 4, 8) === "ftyp" ? text(head, 8, 12) : null);

export const isQuickTime = (head: Uint8Array) => brand(head) === "qt  ";

export function sniffWorkFile(head: Uint8Array): SniffedFile | null {
  if (head.length < 12) return null;
  if (text(head, 0, 8) === "\x89PNG\r\n\x1a\n") return { mime: "image/png", ext: "png" };
  if (text(head, 0, 3) === "\xff\xd8\xff") return { mime: "image/jpeg", ext: "jpg" };
  if (text(head, 0, 4) === "RIFF" && text(head, 8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (text(head, 0, 6) === "GIF87a" || text(head, 0, 6) === "GIF89a") return { mime: "image/gif", ext: "gif" };
  if (text(head, 0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (MP4_BRANDS.has(brand(head) ?? "")) return { mime: "video/mp4", ext: "mp4" };
  return null;
}
