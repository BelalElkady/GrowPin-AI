import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/files/parse-document", async (orig) => ({
  ...(await orig<typeof import("@/lib/files/parse-document")>()),
  extractDocumentText: vi.fn(),
}));
vi.mock("@/lib/files/parse-data", async (orig) => ({
  ...(await orig<typeof import("@/lib/files/parse-data")>()),
  parseDataFile: vi.fn(),
}));

import { DATA_FILE_MAX_BYTES, DOCUMENT_MAX_BYTES } from "@/lib/files/limits";
import { parseDataFile } from "@/lib/files/parse-data";
import { extractDocumentText } from "@/lib/files/parse-document";
import { processDataBytes, processDocumentBytes } from "@/lib/files/process";

const doc = "a/b/c.txt";
const csv = "a/b/c.csv";
const text = (s: string) => new TextEncoder().encode(s);

beforeEach(() => {
  vi.mocked(extractDocumentText).mockReset();
  vi.mocked(parseDataFile).mockReset();
});

describe("processDocumentBytes", () => {
  it("maps a throwing parser to fail corrupt", async () => {
    vi.mocked(extractDocumentText).mockRejectedValue(new Error("boom"));
    expect(await processDocumentBytes(text("x"), doc)).toEqual({
      kind: "fail",
      code: "corrupt",
    });
  });

  it("fails corrupt when the download gave no bytes", async () => {
    expect(await processDocumentBytes(null, doc)).toEqual({
      kind: "fail",
      code: "corrupt",
    });
  });

  it("fails unsupported when the bytes are over the cap", async () => {
    const big = new Uint8Array(DOCUMENT_MAX_BYTES + 1);
    expect(await processDocumentBytes(big, doc)).toEqual({
      kind: "fail",
      code: "unsupported",
    });
    expect(extractDocumentText).not.toHaveBeenCalled();
  });

  it("strips NUL and finishes", async () => {
    vi.mocked(extractDocumentText).mockResolvedValue({
      ok: true,
      text: "a\u0000b",
      pages: null,
    });
    expect(await processDocumentBytes(text("x"), doc)).toEqual({
      kind: "finish",
      text: "ab",
      pages: null,
    });
  });

  it("produces no_text when only NUL remains", async () => {
    vi.mocked(extractDocumentText).mockResolvedValue({
      ok: true,
      text: "\u0000\u0000",
      pages: null,
    });
    expect(await processDocumentBytes(text("x"), doc)).toEqual({
      kind: "fail",
      code: "no_text",
    });
  });
});

describe("processDataBytes", () => {
  it("maps too_many_columns to unsupported", async () => {
    vi.mocked(parseDataFile).mockResolvedValue({
      ok: false,
      error: "too_many_columns",
    });
    expect(await processDataBytes(text("x"), csv)).toEqual({
      kind: "fail",
      code: "unsupported",
    });
  });

  it("keeps too_many_rows", async () => {
    vi.mocked(parseDataFile).mockResolvedValue({
      ok: false,
      error: "too_many_rows",
    });
    expect(await processDataBytes(text("x"), csv)).toEqual({
      kind: "fail",
      code: "too_many_rows",
    });
  });

  it("maps a throwing parser to fail corrupt", async () => {
    vi.mocked(parseDataFile).mockRejectedValue(new Error("boom"));
    expect(await processDataBytes(text("x"), csv)).toEqual({
      kind: "fail",
      code: "corrupt",
    });
  });

  it("fails unsupported over the data cap", async () => {
    const big = new Uint8Array(DATA_FILE_MAX_BYTES + 1);
    expect((await processDataBytes(big, csv)).kind).toBe("fail");
  });

  it("summarises and lists masked column names", async () => {
    vi.mocked(parseDataFile).mockResolvedValue({
      ok: true,
      table: {
        headers: ["Campaign", "Email", "Spend"],
        rows: [
          ["a", "x@y.com", "1"],
          ["b", "z@y.com", "2"],
        ],
      },
    });
    const out = await processDataBytes(text("x"), csv);
    expect(out.kind).toBe("finish");
    if (out.kind === "finish") expect(out.masked).toEqual(["Email"]);
  });
});
