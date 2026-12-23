import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { addressOf, returnPath } from "@/lib/auth/return-path";

describe("returnPath", () => {
  const content = "/app/a1/content";
  it("keeps the whole address of the page that was asked for", () => {
    expect(returnPath("/en/app/a1/content?client=c1&month=2027-02", "en", content)).toBe("/en/app/a1/content?client=c1&month=2027-02");
    // A layout knows only the start of the address.
    expect(returnPath("/ar/app/a1/projects/c1?tab=contacts", "ar", "/app/a1")).toBe("/ar/app/a1/projects/c1?tab=contacts");
    expect(returnPath("/en/app?x=1", "en", "/app")).toBe("/en/app?x=1");
  });
  it("refuses an outside address, or one of another page, and keeps the path it was given", () => {
    for (const bad of [
      null,
      "",
      "https://evil.example/en/app/a1/content",
      "//evil.example/en/app/a1/content",
      "/\\evil.example",
      "/%2F%2Fevil.example",
      "/en/app/a1/content\n//evil.example",
      "/en/app/a1/content?x=%0d%0aLocation:evil",
      "/en/app/a1/contentious",
      "/ar/app/a1/content?client=c1",
      "/en/admin",
      "javascript:alert(1)",
    ])
      expect(returnPath(bad, "en", content)).toBe("/en/app/a1/content");
  });
});

describe("addressOf", () => {
  it("is the path and query, without the router's own parameter", () => {
    expect(addressOf(new NextRequest("http://localhost:3000/en/app/a1/content?client=c1&_rsc=abc&month=2027-02"))).toBe("/en/app/a1/content?client=c1&month=2027-02");
    expect(addressOf(new NextRequest("http://localhost:3000/en/app"))).toBe("/en/app");
  });
});
