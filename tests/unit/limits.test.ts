import { describe, expect, it } from "vitest";
import { DATA_FILE_MAX_BYTES, DOCUMENT_MAX_BYTES, classifyUpload, objectPath } from "@/lib/files/limits";

const A = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";

describe("classifyUpload", () => {
  it("lower-cases the extension and returns the canonical content type", () => {
    expect(classifyUpload("Report.PDF", 1000, "document")).toEqual({
      ok: true,
      ext: "pdf",
      contentType: "application/pdf",
    });
  });

  it("accepts Arabic file names", () => {
    expect(classifyUpload("تقرير الحملة.csv", 1000, "data")).toMatchObject({
      ok: true,
      ext: "csv",
      contentType: "text/csv",
    });
  });

  it("rejects unsupported and wrong-kind extensions", () => {
    expect(classifyUpload("deck.key", 1000, "document")).toEqual({ ok: false, error: "unsupported_type" });
    expect(classifyUpload("data.csv", 1000, "document")).toEqual({ ok: false, error: "unsupported_type" });
    expect(classifyUpload("noextension", 1000, "document")).toEqual({ ok: false, error: "unsupported_type" });
    expect(classifyUpload("trailingdot.", 1000, "document")).toEqual({ ok: false, error: "unsupported_type" });
  });

  it("enforces size limits per kind", () => {
    expect(classifyUpload("a.pdf", DOCUMENT_MAX_BYTES + 1, "document")).toEqual({
      ok: false,
      error: "file_too_large",
    });
    expect(classifyUpload("a.pdf", DOCUMENT_MAX_BYTES, "document").ok).toBe(true);
    expect(classifyUpload("a.xlsx", DATA_FILE_MAX_BYTES, "data").ok).toBe(true);
    expect(classifyUpload("a.xlsx", DATA_FILE_MAX_BYTES + 1, "data")).toEqual({
      ok: false,
      error: "file_too_large",
    });
  });
});

describe("objectPath", () => {
  it("builds agency/client/uuid.ext", () => {
    expect(objectPath(A, C, "csv")).toMatch(new RegExp(`^${A}/${C}/[0-9a-f-]{36}\\.csv$`));
  });
});
