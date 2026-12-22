import { describe, expect, it } from "vitest";
import { formatSize, formatUsed, sizeUnit } from "@/lib/files/format-size";
import { PARSE_ERROR_CODES, parseErrorKey } from "@/lib/files/constants";

describe("sizeUnit", () => {
  it("uses bytes below 1 KB", () => {
    expect(sizeUnit(17)).toEqual({ value: 17, unit: "byte" });
    expect(sizeUnit(1023).unit).toBe("byte");
  });
  it("uses KB below 1 MB", () => {
    expect(sizeUnit(1024)).toEqual({ value: 1, unit: "kilobyte" });
    expect(sizeUnit(1024 * 1024 - 1).unit).toBe("kilobyte");
  });
  it("uses MB from 1 MB", () => {
    expect(sizeUnit(9 * 1024 * 1024)).toEqual({ value: 9, unit: "megabyte" });
    expect(sizeUnit(1024 ** 3 - 1).unit).toBe("megabyte");
  });
  it("uses GB from 1 GB", () => {
    expect(sizeUnit(5 * 1024 ** 3)).toEqual({ value: 5, unit: "gigabyte" });
  });
});

describe("formatSize", () => {
  const format = {
    number: (v: number, o: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat("en", o).format(v),
  } as unknown as Parameters<typeof formatSize>[0];
  it("formats small and large files", () => {
    expect(formatSize(format, 17)).toBe("17 byte");
    expect(formatSize(format, 9 * 1024 * 1024)).toBe("9 MB");
  });
  it("rounds what is used down, so that nearly full never reads as full", () => {
    expect(formatSize(format, 5 * 1024 ** 3 - 1)).toBe("5 GB");
    expect(formatUsed(format, 5 * 1024 ** 3 - 1)).toBe("4.9 GB");
    expect(formatUsed(format, 5 * 1024 ** 3)).toBe("5 GB");
    expect(formatUsed(format, 0)).toBe("0 byte");
  });
});

describe("parseErrorKey", () => {
  it("passes known codes and falls back to corrupt", () => {
    for (const c of PARSE_ERROR_CODES) expect(parseErrorKey(c)).toBe(c);
    expect(parseErrorKey(null)).toBe("corrupt");
    expect(parseErrorKey("weird")).toBe("corrupt");
  });
});
