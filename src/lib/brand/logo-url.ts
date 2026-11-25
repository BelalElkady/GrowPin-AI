// Where a stored logo is served from (a public bucket: logos appear on shared pages). A picture just
// chosen in the browser (a blob: address) is shown as it is, so the preview works before saving.
export function logoUrl(path: string | null): string | null {
  if (path?.startsWith("blob:")) return path;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return path && base ? `${base}/storage/v1/object/public/brand-logos/${path}` : null;
}
