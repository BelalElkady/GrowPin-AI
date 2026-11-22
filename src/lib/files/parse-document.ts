import { decodeWithBom } from "@/lib/website/charset";
import { docxText, pptxText, TooManySlides } from "./ooxml-text";
import { extractPdfText } from "./parse-pdf";

export type ParseResult =
  | { ok: true; text: string; pages: number | null }
  | { ok: false; error: "no_text" | "corrupt" | "unsupported" };

// A byte-order mark picks UTF-8 or UTF-16 (Notepad's "Unicode" is UTF-16LE); without one, UTF-8.
function parseTxt(bytes: Uint8Array): { text: string; pages: null } {
  return { text: decodeWithBom(bytes) ?? new TextDecoder("utf-8", { fatal: false }).decode(bytes), pages: null };
}

export async function extractDocumentText(
  bytes: Uint8Array,
  ext: "pdf" | "docx" | "pptx" | "txt",
): Promise<ParseResult> {
  try {
    if (ext === "pdf") {
      const pdf = await extractPdfText(bytes);
      if (!pdf.ok) return pdf;
      const text = pdf.text.trim();
      return text === "" ? { ok: false, error: "no_text" } : { ok: true, text, pages: pdf.pages };
    }
    let parsed: { text: string; pages: number | null };
    if (ext === "docx") parsed = { text: await docxText(bytes), pages: null };
    else if (ext === "pptx") {
      const { text, slides } = await pptxText(bytes);
      parsed = { text, pages: slides };
    } else parsed = parseTxt(bytes);
    const text = parsed.text.trim();
    if (text === "") return { ok: false, error: "no_text" };
    return { ok: true, text, pages: parsed.pages };
  } catch (e) {
    // More slides than the reader takes is a size limit, not damage.
    return { ok: false, error: e instanceof TooManySlides ? "unsupported" : "corrupt" };
  }
}
