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

// The text colour, white or near-black, with the higher contrast on a colour (WCAG luminance).
export function readableOn(hex: string): "#ffffff" | "#111111" {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // 0.0056 is the luminance of #111111.
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.0556 ? "#ffffff" : "#111111";
}
