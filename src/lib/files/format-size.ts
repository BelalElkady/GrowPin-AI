import type { useFormatter } from "next-intl";

export type SizeUnit = "byte" | "kilobyte" | "megabyte" | "gigabyte";

// Bytes below 1 KB, KB below 1 MB, MB below 1 GB, otherwise GB.
export function sizeUnit(bytes: number): { value: number; unit: SizeUnit } {
  if (bytes < 1024) return { value: bytes, unit: "byte" };
  if (bytes < 1024 * 1024) return { value: bytes / 1024, unit: "kilobyte" };
  if (bytes < 1024 ** 3) return { value: bytes / (1024 * 1024), unit: "megabyte" };
  return { value: bytes / 1024 ** 3, unit: "gigabyte" };
}

// next-intl's formatter, so the unit follows the page language.
type Format = Pick<ReturnType<typeof useFormatter>, "number">;

const inUnit = (format: Format, value: number, unit: SizeUnit) =>
  format.number(value, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 });

export function formatSize(format: Format, bytes: number): string {
  const { value, unit } = sizeUnit(bytes);
  return inUnit(format, value, unit);
}

// What is used of a limit, rounded down, so that nearly full never reads as full.
export function formatUsed(format: Format, bytes: number): string {
  const { value, unit } = sizeUnit(bytes);
  return inUnit(format, Math.floor(value * 10) / 10, unit);
}
