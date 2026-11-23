import { describe, expect, it } from "vitest";
import { readPdfEnv } from "@/worker/env";
import { looksLikePdf, MAX_PDF_BYTES, PdfRenderError, pdfPageUrl, runPdfExport, type PdfJob, type PdfStore } from "@/worker/pdf/job";

const PDF = new TextEncoder().encode("%PDF-1.7\n...");
const job = (over: Partial<PdfJob> = {}): PdfJob => ({
  id: "e1",
  token: "t".repeat(64),
  language: "ar",
  agencyId: "a1",
  clientId: "c1",
  attempt: 1,
  leaseToken: "lease",
  ...over,
});

function fakeStore(j: PdfJob | null, kept = true) {
  const calls: string[] = [];
  const store: PdfStore = {
    claim: async () => j,
    finish: async (_j, bytes) => {
      calls.push(`finish:${bytes.length}`);
      return kept;
    },
    fail: async (_j, error, retry) => {
      calls.push(`fail:${error}:${retry}`);
    },
  };
  return { store, calls };
}

describe("pdfPageUrl", () => {
  it("opens the report's own language page with the token", () => {
    expect(pdfPageUrl("http://web:3000/", job())).toBe(`http://web:3000/ar/r/${"t".repeat(64)}`);
    expect(pdfPageUrl("http://web:3000", job({ language: "en" }))).toContain("/en/r/");
  });
});

describe("runPdfExport", () => {
  it("does nothing when the queue is empty", async () => {
    const { store } = fakeStore(null);
    expect(await runPdfExport({ store, render: async () => PDF, baseUrl: "http://x" })).toBe("none");
  });

  it("renders the page, stores the file and reports ready", async () => {
    const { store, calls } = fakeStore(job());
    const seen: string[] = [];
    const r = await runPdfExport({ store, render: async (u) => (seen.push(u), PDF), baseUrl: "http://web:3000" });
    expect(r).toBe("ready");
    expect(seen[0]).toBe(`http://web:3000/ar/r/${"t".repeat(64)}`);
    expect(calls).toEqual([`finish:${PDF.length}`]);
  });

  it("a failed render is retried until the third attempt, then fails for good", async () => {
    const boom = async () => {
      throw new PdfRenderError("render_timeout");
    };
    const a = fakeStore(job({ attempt: 1 }));
    expect(await runPdfExport({ store: a.store, render: boom, baseUrl: "http://x" })).toBe("retry");
    expect(a.calls).toEqual(["fail:render_timeout:true"]);
    const c = fakeStore(job({ attempt: 3 }));
    expect(await runPdfExport({ store: c.store, render: boom, baseUrl: "http://x" })).toBe("failed");
    expect(c.calls).toEqual(["fail:render_timeout:false"]);
  });

  it("an unexpected error becomes a generic code that never carries the page address", async () => {
    const { store, calls } = fakeStore(job());
    const lines: string[] = [];
    const r = await runPdfExport({
      store,
      render: async (u) => {
        throw new Error(`net::ERR at ${u}`);
      },
      baseUrl: "http://web:3000",
      log: (l) => lines.push(l),
    });
    expect(r).toBe("retry");
    expect(calls).toEqual(["fail:render_failed:true"]);
    expect(lines.join("\n")).not.toContain("t".repeat(64));
  });

  it("refuses output that is not a PDF or is too large, without retrying", async () => {
    const html = fakeStore(job());
    expect(await runPdfExport({ store: html.store, render: async () => new TextEncoder().encode("<html>nope</html>"), baseUrl: "http://x" })).toBe("failed");
    expect(html.calls).toEqual(["fail:bad_output:false"]);
    const big = fakeStore(job());
    const huge = new Uint8Array(MAX_PDF_BYTES + 1);
    huge.set(PDF);
    expect(await runPdfExport({ store: big.store, render: async () => huge, baseUrl: "http://x" })).toBe("failed");
  });

  it("an upload that throws is retried like a render failure; a lost lease is reported", async () => {
    const calls: string[] = [];
    const store: PdfStore = {
      claim: async () => job(),
      finish: async () => {
        throw new Error("storage down");
      },
      fail: async (_j, e, retry) => void calls.push(`${e}:${retry}`),
    };
    expect(await runPdfExport({ store, render: async () => PDF, baseUrl: "http://x" })).toBe("retry");
    expect(calls).toEqual(["upload_failed:true"]);
    expect(await runPdfExport({ store: fakeStore(job(), false).store, render: async () => PDF, baseUrl: "http://x" })).toBe("lost");
  });
});

describe("looksLikePdf", () => {
  it("checks the file header", () => {
    expect(looksLikePdf(PDF)).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode("<!doctype html>"))).toBe(false);
    expect(looksLikePdf(new Uint8Array(3))).toBe(false);
  });
});

describe("readPdfEnv", () => {
  it("needs a browser and a website address", () => {
    expect(readPdfEnv({})).toBeNull();
    expect(readPdfEnv({ CHROMIUM_PATH: "/usr/bin/chromium" })).toBeNull();
    expect(readPdfEnv({ PDF_BASE_URL: "http://web:3000" })).toBeNull();
  });
  it("allows the website and the storage host, and nothing else", () => {
    const e = readPdfEnv({ CHROMIUM_PATH: "/c", PDF_BASE_URL: "http://web:3000/", SUPABASE_URL: "https://abc.supabase.co", SITE_URL: "https://ai.growpin.co" });
    expect(e?.baseUrl).toBe("http://web:3000/");
    expect(e?.allowedOrigins).toEqual(["http://web:3000", "https://abc.supabase.co"]);
  });
  it("falls back to SITE_URL, and refuses a garbled address", () => {
    expect(readPdfEnv({ CHROMIUM_PATH: "/c", SITE_URL: "https://ai.growpin.co" })?.allowedOrigins).toEqual(["https://ai.growpin.co"]);
    expect(readPdfEnv({ CHROMIUM_PATH: "/c", PDF_BASE_URL: "not a url" })).toBeNull();
  });
});
