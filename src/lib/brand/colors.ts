// A colour typed or picked in the brand kit: "#RRGGBB", "RRGGBB" or "#RGB" in any case, returned as
// lowercase "#rrggbb", or null when it is not a colour.
export function parseHex(input: string): string | null {
  const v = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`;
  if (/^[0-9a-f]{3}$/.test(v)) return `#${[...v].map((c) => c + c).join("")}`;
  return null;
}

// Quick colours offered next to the colour fields.
export const BRAND_PRESETS = ["#1f2937", "#0f766e", "#1d4ed8", "#7c3aed", "#be123c", "#c2410c", "#f5ef42", "#111111"] as const;
