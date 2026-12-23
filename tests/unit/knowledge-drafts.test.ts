import { describe, expect, it } from "vitest";
import { isChanged, projectCurrency, toChange, toDraft } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";

const field = (key: string) => fieldByKey(key)!;
const fact = (key: string, patch: Partial<KnowledgeFact>): KnowledgeFact => ({
  field: key,
  value: "Food",
  source: "client_provided",
  sourceRef: null,
  contributorName: "",
  updatedAt: "2026-12-01T00:00:00Z",
  ...patch,
});
const DOC = "11111111-1111-4111-8111-111111111111";

describe("client input drafts", () => {
  it("an untouched field is not a change, saved or empty", () => {
    expect(isChanged(field("industry"), undefined, toDraft(field("industry"), undefined))).toBe(false);
    const f = fact("industry", {});
    expect(isChanged(field("industry"), f, toDraft(field("industry"), f))).toBe(false);
  });

  it("an empty field with only its source or currency moved stays unchanged", () => {
    const d = toDraft(field("budget"), undefined);
    expect(isChanged(field("budget"), undefined, { ...d, currency: "USD" })).toBe(false);
    expect(isChanged(field("budget"), undefined, { ...d, source: "assumption" })).toBe(false);
  });

  it("typing, marking missing, or moving a saved fact's source is a change", () => {
    const empty = toDraft(field("industry"), undefined);
    expect(isChanged(field("industry"), undefined, { ...empty, text: "Food" })).toBe(true);
    expect(isChanged(field("industry"), undefined, { ...empty, source: "missing" })).toBe(true);
    const f = fact("industry", {});
    expect(isChanged(field("industry"), f, { ...toDraft(field("industry"), f), source: "verified" })).toBe(true);
    expect(isChanged(field("industry"), f, { ...toDraft(field("industry"), f), text: "" })).toBe(true);
  });

  it("choosing another cited file is a change", () => {
    const f = fact("industry", { source: "from_document", sourceRef: { document_id: DOC } });
    const d = toDraft(field("industry"), f);
    expect(isChanged(field("industry"), f, d)).toBe(false);
    expect(isChanged(field("industry"), f, { ...d, ref: "22222222-2222-4222-8222-222222222222" })).toBe(true);
  });

  it("turns a draft into the change to save", () => {
    const d = { ...toDraft(field("channels"), undefined), text: "Meta\n\n Google " };
    expect(toChange(field("channels"), d, [])).toEqual({ field: "channels", value: ["Meta", "Google"], source: "client_provided", sourceRef: null });
  });

  it("a missing field saves no value", () => {
    const d = { ...toDraft(field("industry"), undefined), source: "missing" as const };
    expect(toChange(field("industry"), d, [])).toEqual({ field: "industry", value: null, source: "missing", sourceRef: null });
  });

  it("a file source needs a citable item and names it by its kind", () => {
    const d = { ...toDraft(field("industry"), undefined), text: "Food", source: "from_data_file" as const, ref: DOC };
    expect(toChange(field("industry"), d, [])).toBeNull();
    expect(toChange(field("industry"), d, [DOC])?.sourceRef).toEqual({ data_file_id: DOC });
  });

  it("money starts in the project's currency", () => {
    expect(projectCurrency([])).toBe("EGP");
    expect(projectCurrency([{ field: "currency", value: "USD" }])).toBe("USD");
    expect(toDraft(field("budget"), undefined, "USD").currency).toBe("USD");
    // A saved amount keeps the currency it was given in.
    const f = fact("budget", { value: { amount: 5, currency: "SAR", period: "month" } });
    expect(toDraft(field("budget"), f, "USD").currency).toBe("SAR");
  });

  it("a target round-trips", () => {
    const value = { measure: "leads", amount: 120, period: "quarter" };
    const f = fact("target", { value });
    const d = toDraft(field("target"), f);
    expect(isChanged(field("target"), f, d)).toBe(false);
    expect(isChanged(field("target"), f, { ...d, amount: "130" })).toBe(true);
    expect(toChange(field("target"), d, [])?.value).toEqual(value);
    expect(toChange(field("target"), { ...d, text: "" }, [])).toBeNull();
  });

  it("a link typed without its scheme gets one", () => {
    const d = { ...toDraft(field("social_profiles"), undefined), text: "instagram.com/growpin\nhttps://x.com/growpin" };
    expect(toChange(field("social_profiles"), d, [])?.value).toEqual(["https://instagram.com/growpin", "https://x.com/growpin"]);
  });

  it("an invalid value cannot be saved", () => {
    expect(toChange(field("industry"), toDraft(field("industry"), undefined), [])).toBeNull();
    const d = { ...toDraft(field("products"), undefined), text: "Box | cheap" };
    expect(toChange(field("products"), d, [])).toBeNull();
  });
});
