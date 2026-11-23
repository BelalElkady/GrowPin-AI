import { z } from "zod";

export const MAX_LOGO_BYTES = 512 * 1024;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const brandKitSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  primaryColor: hex,
  accentColor: hex,
  contactLine: z.string().trim().max(200),
  footerText: z.string().trim().max(300),
});

export type BrandKitInput = z.infer<typeof brandKitSchema>;

export type LogoExt = "png" | "jpg" | "webp";

// The type comes from the file's own first bytes, never from its name or the browser's MIME.
// SVG is refused on purpose: it can carry scripts and the logo is shown on shared pages.
export function detectLogo(bytes: Uint8Array): LogoExt | null {
  const at = (i: number) => bytes[i];
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => at(i) === b)) return "png";
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "jpg";
  const tag = (s: string, off: number) => [...s].every((c, i) => at(off + i) === c.charCodeAt(0));
  if (bytes.length >= 12 && tag("RIFF", 0) && tag("WEBP", 8)) return "webp";
  return null;
}

export const CONTENT_TYPE: Record<LogoExt, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/;
export const isLogoPath = (p: unknown): p is string => typeof p === "string" && PATH.test(p);
