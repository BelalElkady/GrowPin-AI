// Shared input validation for agency name and country. Returns null when
// the input is invalid.
export function parseAgencyInput(input: {
  name?: unknown;
  country?: unknown;
}): { name: string; country: string | undefined } | null {
  const name = String(input?.name ?? "").trim();
  const country = String(input?.country ?? "")
    .trim()
    .toUpperCase();
  if (name.length < 2 || name.length > 120) return null;
  if (country && !/^[A-Z]{2}$/.test(country)) return null;
  return { name, country: country || undefined };
}
