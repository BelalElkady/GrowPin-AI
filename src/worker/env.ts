import { MissingEnvError } from "@/lib/env";

export type WorkerEnv = { supabaseUrl: string; serviceKey: string };
export type MailEnv = { apiKey: string; from: string; siteUrl: string };

// The only reader of the service-role key (README rule 6). It is set in the Trigger.dev
// environment and, for local scripts, in the shell; never on Vercel.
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
