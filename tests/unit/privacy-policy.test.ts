import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { PRIVACY_SECTIONS, privacyBlocks } from "@/lib/privacy/policy";

describe("privacy policy", () => {
  it("shows every section that is written, in both languages", () => {
    expect(Object.keys(en.privacy.sections).sort()).toEqual([...PRIVACY_SECTIONS].sort());
    expect(Object.keys(ar.privacy.sections).sort()).toEqual([...PRIVACY_SECTIONS].sort());
  });

  it("has the same paragraphs and lists in English and Arabic", () => {
    const shape = (body: string) => privacyBlocks(body).map((b) => (typeof b === "string" ? "p" : b.length));
    for (const id of PRIVACY_SECTIONS) expect(shape(ar.privacy.sections[id].body), id).toEqual(shape(en.privacy.sections[id].body));
  });

  it("splits text into paragraphs and lists", () => {
    expect(privacyBlocks("One\n- a\n- b\nTwo")).toEqual(["One", ["a", "b"], "Two"]);
  });
});
