// One PDF export: claim, render the client view with a browser, store the file. The renderer and
// the store are given in, so this logic is tested without a browser or a database.

export type PdfJob = {
  id: string;
  token: string;
  language: "en" | "ar";
  agencyId: string;
  clientId: string;
  attempt: number;
  leaseToken: string;
};

export interface PdfStore {
  /** The next export waiting (or whose worker died); null when there is none. */
  claim(leaseSeconds: number): Promise<PdfJob | null>;
  /** Stores the file and marks the export ready. False when the lease was lost. */
  finish(job: PdfJob, bytes: Uint8Array): Promise<boolean>;
  /** A retry puts it back in the queue; otherwise it fails for good. */
  fail(job: PdfJob, error: string, retry: boolean): Promise<void>;
}

export type PdfRenderer = (url: string) => Promise<Uint8Array>;

export const MAX_PDF_BYTES = 24 * 1024 * 1024;
export const PDF_LEASE_SECONDS = 300;

// The page address holds the link token, so it never goes into logs or error codes.
export function pdfPageUrl(
  baseUrl: string,
  job: Pick<PdfJob, "language" | "token">,
): string {
  return `${baseUrl.replace(/\/+$/, "")}/${job.language === "ar" ? "ar" : "en"}/r/${job.token}`;
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  return (
    bytes.length > 8 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

export type PdfOutcome = "none" | "ready" | "retry" | "failed" | "lost";

export class PdfRenderError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "PdfRenderError";
  }
}

export async function runPdfExport(deps: {
  store: PdfStore;
  render: PdfRenderer;
  baseUrl: string;
  log?: (line: string) => void;
}): Promise<PdfOutcome> {
  const log = deps.log ?? (() => {});
  const job = await deps.store.claim(PDF_LEASE_SECONDS);
  if (!job) return "none";
  const started = Date.now();
  let bytes: Uint8Array;
  try {
    bytes = await deps.render(pdfPageUrl(deps.baseUrl, job));
  } catch (e) {
    const code = e instanceof PdfRenderError ? e.code : "render_failed";
    const retry = job.attempt < 3;
    log(
      `pdf ${job.id} attempt ${job.attempt}: ${code}${retry ? " (will retry)" : ""}`,
    );
    await deps.store.fail(job, code, retry);
    return retry ? "retry" : "failed";
  }
  if (!looksLikePdf(bytes) || bytes.length > MAX_PDF_BYTES) {
    log(`pdf ${job.id} attempt ${job.attempt}: bad_output`);
    await deps.store.fail(job, "bad_output", false);
    return "failed";
  }
  try {
    const kept = await deps.store.finish(job, bytes);
    log(
      `pdf ${job.id} ${kept ? "ready" : "lease lost"} (${bytes.length} bytes, ${((Date.now() - started) / 1000).toFixed(1)} s)`,
    );
    return kept ? "ready" : "lost";
  } catch (e) {
    const retry = job.attempt < 3;
    log(
      `pdf ${job.id} attempt ${job.attempt}: upload_failed${e instanceof Error ? ` (${e.name})` : ""}`,
    );
    await deps.store.fail(job, "upload_failed", retry);
    return retry ? "retry" : "failed";
  }
}
