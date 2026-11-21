import { describe, expect, it } from "vitest";
import { extractDocumentText } from "@/lib/files/parse-document";
import { makeDocx, makePdf, makePptx } from "./fixtures/make-files";

describe("extractDocumentText", () => {
  it("extracts PDF text and page count", async () => {
    const r = await extractDocumentText(await makePdf(["Hello", "World"]), "pdf");
    expect(r).toMatchObject({ ok: true, pages: 2 });
    expect(r.ok && r.text).toContain("Hello");
  });

  it("extracts DOCX text including Arabic", async () => {
    const r = await extractDocumentText(await makeDocx(["Brand guide", "مرحبا"]), "docx");
    expect(r.ok && r.text).toContain("مرحبا");
  });

  it("extracts PPTX slides in numeric order with slide count", async () => {
    const slides = Array.from({ length: 11 }, (_, i) => `Slide ${i + 1}`);
    const r = await extractDocumentText(await makePptx(slides), "pptx");
    expect(r).toMatchObject({ ok: true, pages: 11 });
    const text = r.ok ? r.text : "";
    expect(text.indexOf("Slide 2")).toBeLessThan(text.indexOf("Slide 10"));
    expect(await extractDocumentText(await makePptx(["Slide one", "Slide two"]), "pptx")).toMatchObject({
      ok: true,
      pages: 2,
    });
  });

  it("decodes TXT as UTF-8 and strips the BOM", async () => {
    expect(await extractDocumentText(new TextEncoder().encode("﻿notes"), "txt")).toMatchObject({
      ok: true,
      text: "notes",
    });
  });

  it("maps whitespace-only content to no_text", async () => {
    expect(await extractDocumentText(await makePdf([]), "pdf")).toEqual({ ok: false, error: "no_text" });
    expect(await extractDocumentText(new TextEncoder().encode("  \n "), "txt")).toEqual({
      ok: false,
      error: "no_text",
    });
  });

  it("maps garbage and empty input to corrupt without throwing", async () => {
    const junk = new Uint8Array([1, 2, 3]);
    for (const ext of ["pdf", "docx", "pptx"] as const) {
      expect(await extractDocumentText(junk, ext)).toEqual({ ok: false, error: "corrupt" });
      expect(await extractDocumentText(new Uint8Array(0), ext)).toEqual({ ok: false, error: "corrupt" });
    }
  });
});
