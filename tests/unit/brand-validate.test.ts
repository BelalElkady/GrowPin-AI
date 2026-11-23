import { describe, expect, it } from "vitest";
import { brandKitSchema, detectLogo, isLogoPath } from "@/lib/brand/validate";

const bytes = (...n: number[]) => new Uint8Array(n);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe("detectLogo", () => {
  it("recognises PNG, JPEG and WebP by their first bytes", () => {
    expect(detectLogo(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
    expect(detectLogo(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpg");
    expect(detectLogo(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")))).toBe("webp");
  });

  it("refuses SVG, HTML, GIF, empty and truncated files whatever they are named", () => {
    expect(detectLogo(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(detectLogo(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(detectLogo(new TextEncoder().encode("GIF89a"))).toBeNull();
    expect(detectLogo(bytes())).toBeNull();
    expect(detectLogo(bytes(0x89, 0x50))).toBeNull();
    expect(detectLogo(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WAVE")))).toBeNull();
  });
});

describe("brandKitSchema", () => {
  const ok = { displayName: " Nile Studio ", primaryColor: "#112233", accentColor: "#FFAA00", contactLine: "", footerText: "" };

  it("accepts a valid kit and trims text", () => {
    expect(brandKitSchema.parse(ok).displayName).toBe("Nile Studio");
  });

  it.each([
    { displayName: "  " },
    { displayName: "x".repeat(101) },
    { primaryColor: "red" },
    { accentColor: "#12345" },
    { accentColor: "#12345g" },
    { contactLine: "x".repeat(201) },
    { footerText: "x".repeat(301) },
  ])("rejects %o", (patch) => {
    expect(brandKitSchema.safeParse({ ...ok, ...patch }).success).toBe(false);
  });
});

describe("isLogoPath", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it("accepts only <agency>/<uuid>.<image ext>", () => {
    expect(isLogoPath(`${id}/${id}.png`)).toBe(true);
    expect(isLogoPath(`${id}/${id}.svg`)).toBe(false);
    expect(isLogoPath(`../${id}.png`)).toBe(false);
    expect(isLogoPath(null)).toBe(false);
  });
});
