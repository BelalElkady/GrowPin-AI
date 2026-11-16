import { describe, expect, it } from "vitest";
import { clientInputSchema } from "@/lib/clients/schema";

describe("clientInputSchema", () => {
  it("trims the name and accepts an empty website", () => {
    expect(
      clientInputSchema.safeParse({ name: "  Nile Dental  ", website: "" })
        .success,
    ).toBe(true);
    expect(
      clientInputSchema.parse({ name: " Nile Dental ", website: "" }).name,
    ).toBe("Nile Dental");
  });
  it("rejects an empty name", () => {
    expect(clientInputSchema.safeParse({ name: "", website: "" }).success).toBe(
      false,
    );
  });
  it("rejects non-http websites", () => {
    expect(
      clientInputSchema.safeParse({ name: "x", website: "ftp://x.com" })
        .success,
    ).toBe(false);
    expect(
      clientInputSchema.safeParse({ name: "x", website: "https://x.com" })
        .success,
    ).toBe(true);
  });
  it("rejects names over 160 chars", () => {
    expect(clientInputSchema.safeParse({ name: "x".repeat(161) }).success).toBe(
      false,
    );
  });
});
