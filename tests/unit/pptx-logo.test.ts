import { describe, expect, it } from "vitest";
import { deckLogo } from "@/lib/pptx/logo";

const png = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
};
// SOI, an APP0 segment to skip, then a baseline frame header.
const jpg = (w: number, h: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

describe("deck logo", () => {
  it("reads a PNG's and a JPEG's size so the logo keeps its shape", () => {
    expect(deckLogo(png(400, 100))).toMatchObject({ width: 400, height: 100 });
    expect(deckLogo(png(400, 100))!.data.startsWith("image/png;base64,")).toBe(true);
    expect(deckLogo(jpg(300, 150))).toMatchObject({ width: 300, height: 150 });
  });

  it("leaves out anything PowerPoint cannot be relied on to show", () => {
    expect(deckLogo(new TextEncoder().encode("RIFF0000WEBPxxxx"))).toBeNull();
    expect(deckLogo(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    expect(deckLogo(png(0, 100))).toBeNull();
  });
});
