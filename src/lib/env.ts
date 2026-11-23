// Typed access to the public environment. Every value is read through a
// literal `process.env.NEXT_PUBLIC_X` expression (see `publicEnv`) so Next
// inlines it into browser bundles; dynamic lookups would be undefined there.

export type PublicEnv = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  siteUrl: string;
};

export type PublicEnvSource = {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  NEXT_PUBLIC_SITE_URL?: string;
  NODE_ENV?: string;
};

const DEV_SITE_URL = "http://localhost:3000";

export class MissingEnvError extends Error {
  constructor(name: string, detail = "is not set") {
    super(
      `Environment variable ${name} ${detail}. Set it in .env.local (local) or in the hosting project's environment variables.`,
    );
    this.name = "MissingEnvError";
  }
}

function required(name: string, value: string | undefined): string {
  const v = value?.trim();
  if (!v) throw new MissingEnvError(name);
  return v;
}

function httpUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MissingEnvError(name, `is not a valid URL ("${value}")`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new MissingEnvError(name, "must be an http(s) URL");
  return value.replace(/\/+$/, "");
}

// Pure: validates a source record. The localhost site URL default applies only
// outside production, so a production deploy never emails localhost links.
export function readPublicEnv(source: PublicEnvSource): PublicEnv {
  const supabaseUrl = httpUrl(
    "NEXT_PUBLIC_SUPABASE_URL",
    required("NEXT_PUBLIC_SUPABASE_URL", source.NEXT_PUBLIC_SUPABASE_URL),
  );
  const supabaseAnonKey = required(
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    source.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
  const rawSite = source.NEXT_PUBLIC_SITE_URL?.trim();
  const siteUrl = rawSite
    ? httpUrl("NEXT_PUBLIC_SITE_URL", rawSite)
    : source.NODE_ENV === "production"
      ? required("NEXT_PUBLIC_SITE_URL", rawSite)
      : DEV_SITE_URL;
  return { supabaseUrl, supabaseAnonKey, siteUrl };
}

let cached: PublicEnv | undefined;

export function publicEnv(): PublicEnv {
  cached ??= readPublicEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NODE_ENV: process.env.NODE_ENV,
  });
  return cached;
}

// True on a production host: Vercel sets VERCEL, and the production Docker image sets
// GROWPIN_PRODUCTION. Test-only switches are ignored when this is true.
export function isProductionHost(source: Record<string, string | undefined> = process.env): boolean {
  return Boolean(source.VERCEL?.trim() || source.GROWPIN_PRODUCTION?.trim());
}
