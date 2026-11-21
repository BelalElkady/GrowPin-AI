import type { useFormatter } from "next-intl";

export type SizeUnit = "byte" | "kilobyte" | "megabyte";

// Bytes below 1 KB, KB below 1 MB, otherwise MB.
export function sizeUnit(bytes: number): { value: number; unit: SizeUnit } {
  if (bytes < 1024) return { value: bytes, unit: "byte" };
  if (bytes < 1024 * 1024) return { value: bytes / 1024, unit: "kilobyte" };
  return { value: bytes / (1024 * 1024), unit: "megabyte" };
}

// `format` is next-intl's formatter, so the unit follows the page language.
export function formatSize(
  format: Pick<ReturnType<typeof useFormatter>, "number">,
  bytes: number,
): string {
  const { value, unit } = sizeUnit(bytes);
  return format.number(value, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: 1,
  });
}
