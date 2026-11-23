// Where a stored logo is served from (a public bucket: logos appear on shared pages).
export function logoUrl(path: string | null): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return path && base ? `${base}/storage/v1/object/public/brand-logos/${path}` : null;
}
