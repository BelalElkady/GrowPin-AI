import { describe, expect, it } from "vitest";
import { isQuickTime, sniffWorkFile, WORK_FILE_MAX_BYTES, WORK_FILE_TYPES } from "@/lib/files/sniff";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? ascii(p) : p)));
const ftyp = (brand: string) => bytes([0x00, 0x00, 0x00, 0x20], "ftyp", brand, [0x00, 0x00, 0x02, 0x00]);
const PNG = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d], "IHDR");

describe("sniffWorkFile", () => {
  it.each([
    ["PNG", PNG, "image/png", "png"],
    ["JPEG", bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], "JFIF", [0x00, 0x01]), "image/jpeg", "jpg"],
    ["WebP", bytes("RIFF", [0x24, 0x00, 0x00, 0x00], "WEBPVP8 "), "image/webp", "webp"],
    ["GIF 89a", bytes("GIF89a", [0x01, 0x00, 0x01, 0x00, 0x80, 0x00]), "image/gif", "gif"],
    ["GIF 87a", bytes("GIF87a", [0x01, 0x00, 0x01, 0x00, 0x80, 0x00]), "image/gif", "gif"],
    ["PDF", bytes("%PDF-1.7\n", [0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]), "application/pdf", "pdf"],
  ])("knows %s by its bytes", (_name, head, mime, ext) => {
    expect(sniffWorkFile(head)).toEqual({ mime, ext });
  });

  it.each(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9", "mp41", "mp42", "avc1", "M4V ", "M4VH", "M4VP", "MSNV", "dash"])("knows an MP4 of brand '%s'", (brand) => {
    expect(sniffWorkFile(ftyp(brand))).toEqual({ mime: "video/mp4", ext: "mp4" });
  });

  it.each([
    ["a MOV", ftyp("qt  ")],
    ["a HEIC picture", ftyp("heic")],
    ["SVG", bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ["an SVG with a declaration", bytes('<?xml version="1.0"?><svg></svg>')],
    ["HTML named .png", bytes("<!DOCTYPE html><html></html>")],
    ["plain text", bytes("just some words in a file")],
    ["a RIFF that is not WebP", bytes("RIFF", [0x24, 0x00, 0x00, 0x00], "WAVEfmt ")],
    ["an empty file", new Uint8Array()],
    ["fewer than 12 bytes of a real PNG", PNG.subarray(0, 11)],
    ["fewer than 12 bytes of a real PDF", bytes("%PDF-1.7")],
  ])("refuses %s", (_name, head) => {
    expect(sniffWorkFile(head)).toBeNull();
  });

  it("tells a MOV apart, so it can be refused with advice", () => {
    expect(isQuickTime(ftyp("qt  "))).toBe(true);
    expect(isQuickTime(ftyp("isom"))).toBe(false);
    expect(isQuickTime(PNG)).toBe(false);
  });

  it("states the limits the bucket has", () => {
    expect(WORK_FILE_MAX_BYTES).toBe(52_428_800);
    expect(WORK_FILE_TYPES).toEqual(["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "application/pdf"]);
  });
});
