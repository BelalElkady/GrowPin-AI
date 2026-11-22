import { randomBytes } from "node:crypto";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  ByteInput,
  CappedOutput,
  DecodeLimit,
  decodeAscii85,
  decodeAsciiHex,
  decodeFlate,
  decodeLzw,
  decodeRunLength,
} from "@/lib/files/pdf-filters";
import { ascii85 } from "./fixtures/make-pdfs";

const run = (decode: (i: ByteInput, o: CappedOutput) => void, data: Uint8Array, cap = 64 << 20) => {
  const out = new CappedOutput(cap);
  decode(new ByteInput(data, 0, data.length), out);
  return Buffer.from(out.bytes());
};

describe("PDF stream decoders (pdf.js semantics)", () => {
  it("inflate like zlib for every block type", () => {
    const text = Buffer.from("The quick brown fox jumps over the lazy dog. ".repeat(2000));
    const samples = [
      text,
      randomBytes(70_000), // stored blocks
      Buffer.concat([text, randomBytes(5000), text]),
      Buffer.alloc(0),
    ];
    for (const s of samples) {
      for (const level of [0, 1, 6, 9]) {
        expect(run(decodeFlate, zlib.deflateSync(s, { level })).equals(s)).toBe(true);
      }
      const fixed = zlib.deflateSync(s, { strategy: zlib.constants.Z_FIXED });
      expect(run(decodeFlate, fixed).equals(s)).toBe(true);
    }
  });

  it("keeps what was decoded before truncated or corrupt data, and ignores a bad header", () => {
    const text = Buffer.from("abcdefghij".repeat(5000));
    const z = zlib.deflateSync(text, { level: 0 });
    const partial = run(decodeFlate, z.subarray(0, 30_000));
    // pdf.js counts a truncated stored block at its declared length, the missing part as zeros.
    expect(partial.length).toBeGreaterThanOrEqual(29_000);
    expect(partial.subarray(0, 29_000).equals(text.subarray(0, 29_000))).toBe(true);
    expect(run(decodeFlate, Buffer.from([0x12, 0x34, 1, 2, 3])).length).toBe(0);
  });

  it("stops at the output cap instead of growing", () => {
    const bomb = zlib.deflateSync(Buffer.alloc(8 << 20));
    expect(() => run(decodeFlate, bomb, 1 << 20)).toThrow(DecodeLimit);
    expect(() => run(decodeRunLength, Buffer.from([129, 1, 129, 1, 128]), 200)).toThrow(DecodeLimit);
  });

  it("decode LZW (the PDF reference example), ASCII85, ASCIIHex and RunLength", () => {
    const lzw = Buffer.from([0x80, 0x0b, 0x60, 0x50, 0x22, 0x0c, 0x0c, 0x85, 0x01]);
    expect(run((i, o) => decodeLzw(i, o, 1), lzw).toString("latin1")).toBe("-----A---B");
    const data = randomBytes(1001);
    expect(run(decodeAscii85, ascii85(data)).equals(data)).toBe(true);
    expect(run(decodeAscii85, Buffer.from("z~>")).equals(Buffer.alloc(4))).toBe(true);
    expect(run(decodeAsciiHex, Buffer.from("48 65 6C6c6F7>")).toString("latin1")).toBe("Hellop");
    expect(run(decodeRunLength, Buffer.from([2, 97, 98, 99, 254, 120, 128])).toString("latin1")).toBe("abcxxx");
  });
});
