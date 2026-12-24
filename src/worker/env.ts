import { isProductionHost, MissingEnvError } from "@/lib/env";

export type WorkerEnv = { supabaseUrl: string; serviceKey: string };
export type MailEnv = { apiKey: string; from: string; siteUrl: string };

// The only reader of the service-role key (README rule 6). In production it is set
// only in worker.env on the VPS and, for local scripts, in the shell; never for the website.
export function readWorkerEnv(source: Record<string, string | undefined>): WorkerEnv {
  const supabaseUrl = (source.SUPABASE_URL ?? source.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const serviceKey = source.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl) throw new MissingEnvError("SUPABASE_URL");
  if (!serviceKey) throw new MissingEnvError("SUPABASE_SERVICE_ROLE_KEY");
  return { supabaseUrl, serviceKey };
}

// Run emails need all three settings; with any missing the worker sends none (and claims none).
export function readMailEnv(source: Record<string, string | undefined>): MailEnv | null {
  const apiKey = source.RESEND_API_KEY?.trim();
  const from = source.EMAIL_FROM?.trim();
  const siteUrl = source.SITE_URL?.trim();
  return apiKey && from && siteUrl ? { apiKey, from, siteUrl } : null;
}

export type PdfEnv = { chromiumPath: string; baseUrl: string; allowedOrigins: string[] };

// PDF export needs a Chromium binary and the address the website answers on from inside the
// worker's network (PDF_BASE_URL, e.g. http://web:3000; falls back to SITE_URL). With either missing
// the worker claims no exports. Pages may load only from that address and from the storage host.
export function readPdfEnv(source: Record<string, string | undefined>): PdfEnv | null {
  const chromiumPath = source.CHROMIUM_PATH?.trim();
  const baseUrl = (source.PDF_BASE_URL ?? source.SITE_URL)?.trim();
  if (!chromiumPath || !baseUrl) return null;
  const supabase = (source.SUPABASE_URL ?? source.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const origin = (u: string) => {
    try {
      return new URL(u).origin;
    } catch {
      return null;
    }
  };
  const base = origin(baseUrl);
  if (!base) return null;
  const allowedOrigins = [base, ...(supabase && origin(supabase) ? [origin(supabase)!] : [])];
  return { chromiumPath, baseUrl, allowedOrigins };
}

// Where HubSpot answers: its own address, or a local stand-in for e2e, which a production host ignores.
export function readHubspotUrl(source: Record<string, string | undefined>): string | undefined {
  const fake = source.HUBSPOT_FAKE_BASE_URL?.trim().replace(/\/+$/, "");
  return fake && !isProductionHost(source) ? fake : undefined;
}
