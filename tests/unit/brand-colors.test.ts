import { describe, expect, it } from "vitest";
import { parseHex } from "@/lib/brand/colors";
import { logoUrl } from "@/lib/brand/logo-url";

describe("parseHex", () => {
  it("accepts six digits with or without the hash, in any case", () => {
    expect(parseHex("#112233")).toBe("#112233");
    expect(parseHex("AABBCC")).toBe("#aabbcc");
    expect(parseHex("  #F5EF42 ")).toBe("#f5ef42");
  });
  it("expands three digits", () => {
    expect(parseHex("#fa0")).toBe("#ffaa00");
    expect(parseHex("0f8")).toBe("#00ff88");
  });
  it("refuses anything else", () => {
    for (const bad of ["", "#12", "#12345", "#1234567", "#ggg", "red", "rgb(1,2,3)", "#11 22 33"]) expect(parseHex(bad)).toBeNull();
  });
});

describe("logoUrl", () => {
  it("lets a picture chosen in the browser show before it is saved", () => {
    expect(logoUrl("blob:http://localhost:3000/abc")).toBe("blob:http://localhost:3000/abc");
  });
  it("still turns a stored path into a public address, and nothing into nothing", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
    expect(logoUrl("a/b.png")).toBe("https://x.supabase.co/storage/v1/object/public/brand-logos/a/b.png");
    expect(logoUrl(null)).toBeNull();
  });
});
