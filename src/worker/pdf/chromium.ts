import puppeteer from "puppeteer-core";
import { PdfRenderError, type PdfRenderer } from "./job";

export type ChromiumOptions = {
  /** The Chromium binary (CHROMIUM_PATH). */
  executablePath: string;
  /** Origins the page may load from: the website itself and the storage host that serves logos. */
  allowedOrigins: string[];
  /** Whole-render limit (default 90 s). */
  timeoutMs?: number;
};

// Renders one page to a PDF in a fresh browser that is always closed afterwards. Only our own
// pages are opened, and every request outside the allowed origins is refused, so a page can never
// reach another site or an internal service. The sandbox flag is off because the container runs
// as a non-root user without user namespaces; what is rendered is only our own server-built pages.
export function createChromiumRenderer(o: ChromiumOptions): PdfRenderer {
  const limit = o.timeoutMs ?? 90_000;
  const origins = o.allowedOrigins.map((x) => x.replace(/\/+$/, ""));
  const allowed = (url: string) =>
    url.startsWith("data:") ||
    url.startsWith("blob:") ||
    origins.some((origin) => url === origin || url.startsWith(`${origin}/`));

  return async (url) => {
    const browser = await puppeteer.launch({
      executablePath: o.executablePath,
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--disable-extensions",
        "--hide-scrollbars",
      ],
      protocolTimeout: limit,
    });
    const timer = setTimeout(() => void browser.close().catch(() => {}), limit);
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(limit);
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        if (allowed(req.url())) void req.continue().catch(() => {});
        else void req.abort("blockedbyclient").catch(() => {});
      });
      const res = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: limit,
      });
      if (!res || res.status() !== 200)
        throw new PdfRenderError("page_unavailable");
      try {
        await page.waitForSelector('[data-testid="shared-report"]', {
          timeout: 15_000,
        });
      } catch {
        throw new PdfRenderError("page_unavailable");
      }
      // Closed sections would print empty; the fonts must be in before the page is laid out.
      await page.evaluate(async () => {
        document.querySelectorAll("details").forEach((d) => (d.open = true));
        // Fonts and every image (the logo) must be in before the page is laid out for print.
        await Promise.all([
          document.fonts.ready,
          ...[...document.images].map((img) =>
            img.complete ? null : img.decode().catch(() => null),
          ),
        ]);
      });
      await page.emulateMediaType("print");
      // The client may pick a dark page on screen; the PDF is always the light one.
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
      return await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" },
      });
    } catch (e) {
      if (e instanceof PdfRenderError) throw e;
      throw new PdfRenderError(
        /timeout|closed|Target/i.test(e instanceof Error ? e.message : "")
          ? "render_timeout"
          : "render_failed",
      );
    } finally {
      clearTimeout(timer);
      await browser.close().catch(() => {});
    }
  };
}
