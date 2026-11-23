import { describe, expect, it } from "vitest";
import { assertLocalUrl } from "../../scripts/run-local-job";

describe("local runner", () => {
  it("refuses a non-local Supabase URL", () => {
    expect(() => assertLocalUrl("https://abc.supabase.co")).toThrow();
    expect(() => assertLocalUrl("http://127.0.0.1.evil.com:55321")).toThrow();
    expect(() => assertLocalUrl("not a url")).toThrow();
    expect(() => assertLocalUrl("http://127.0.0.1:55321")).not.toThrow();
    expect(() => assertLocalUrl("http://localhost:55321")).not.toThrow();
  });
});
