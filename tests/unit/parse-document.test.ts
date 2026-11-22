import JSZip from "jszip";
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

  it("decodes UTF-16 TXT (Notepad's Unicode) by its byte-order mark, and BOM-less text as UTF-8", async () => {
    const text = "مرحبا\r\nBrand notes";
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
    const be = Buffer.from(le);
    be.swap16(); // FE FF and big-endian code units
    for (const bytes of [le, be]) {
      expect(await extractDocumentText(new Uint8Array(bytes), "txt")).toEqual({ ok: true, text, pages: null });
    }
    expect(await extractDocumentText(new TextEncoder().encode(text), "txt")).toEqual({ ok: true, text, pages: null });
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

  describe("zip bombs", () => {
    const bomb = async (path: string, extra: Record<string, string> = {}) => {
      const zip = new JSZip();
      zip.file(path, new Uint8Array(50 * 1024 * 1024), { compression: "DEFLATE" });
      for (const [k, v] of Object.entries(extra)) zip.file(k, v);
      return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    };

    it("rejects a high-ratio PPTX before inflating", async () => {
      const bytes = await bomb("ppt/slides/slide1.xml");
      expect(bytes.length).toBeLessThan(200_000);
      expect(await extractDocumentText(bytes, "pptx")).toEqual({ ok: false, error: "corrupt" });
    });

    it("rejects a high-ratio DOCX before its XML is read", async () => {
      const bytes = await bomb("word/document.xml");
      expect(await extractDocumentText(bytes, "docx")).toEqual({ ok: false, error: "corrupt" });
    });

    it("aborts a DOCX whose declared size is forged", async () => {
      const bytes = await bomb("word/document.xml");
      forgeSize(bytes);
      expect(await extractDocumentText(bytes, "docx")).toEqual({ ok: false, error: "corrupt" });
    });

    it("aborts a PPTX whose declared size is forged", async () => {
      const bytes = await bomb("ppt/slides/slide1.xml");
      forgeSize(bytes);
      expect(await extractDocumentText(bytes, "pptx")).toEqual({ ok: false, error: "corrupt" });
    });

    const forgeSize = (bytes: Uint8Array) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let patched = 0;
      for (let i = 0; i + 28 < bytes.length; i++) {
        if (view.getUint32(i, true) === 0x02014b50 && view.getUint32(i + 24, true) === 50 * 1024 * 1024) {
          view.setUint32(i + 24, 1000, true);
          patched++;
        }
      }
      expect(patched).toBe(1);
    };
  });
});
