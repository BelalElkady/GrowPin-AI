import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";
import { FIELDS, fieldByKey, TARGET_MEASURES } from "@/lib/knowledge/fields";
import { validateFactValue } from "@/lib/knowledge/values";

const check = (key: string, value: unknown) =>
  validateFactValue(fieldByKey(key)!, value).ok;

describe("field registry", () => {
  it("marks the required fields in order", () => {
    expect(FIELDS.filter((f) => f.required).map((f) => f.key)).toEqual([
      "company",
      "country",
      "industry",
      "business_model",
      "products",
      "ideal_customers",
      "objectives",
      "currency",
    ]);
  });

  it("asks for the same required fields as the database does to finish a project's setup", () => {
    const dir = "supabase/migrations";
    const sql = readdirSync(dir).sort().map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");
    const lists = [...sql.matchAll(/create (?:or replace )?function private\.setup_required_facts\(\)[\s\S]*?array\[([^\]]+)\]/g)];
    const inDb = [...lists.at(-1)![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(inDb).toEqual(FIELDS.filter((f) => f.required).map((f) => f.key));
  });

  it("has en and ar labels and hints for every field", () => {
    for (const f of FIELDS) {
      const e = (en.knowledge.fields as Record<string, { label: string; hint: string }>)[f.key];
      const a = (ar.knowledge.fields as Record<string, { label: string; hint: string }>)[f.key];
      expect(e.label).toBeTruthy();
      expect(e.hint).toBeTruthy();
      expect(a.label).toBeTruthy();
      expect(a.hint).toBeTruthy();
    }
  });

  it("has en and ar labels for every option and target measure", () => {
    for (const messages of [en, ar]) {
      const options = messages.knowledge.options as Record<string, Record<string, string>>;
      for (const f of FIELDS) for (const o of f.options ?? []) expect(options[f.key]?.[o], `${f.key}.${o}`).toBeTruthy();
      for (const m of TARGET_MEASURES) expect(options.target?.[m], m).toBeTruthy();
    }
  });
});

describe("validateFactValue", () => {
  it("validates select values", () => {
    expect(check("business_model", "d2c")).toBe(true);
    expect(check("business_model", "saas")).toBe(false);
  });

  it("validates text and longtext", () => {
    expect(check("industry", "   ")).toBe(false);
    expect(check("industry", "Retail")).toBe(true);
    expect(check("industry", "x".repeat(201))).toBe(false);
    expect(check("company", "x".repeat(4000))).toBe(true);
    expect(check("company", "x".repeat(4001))).toBe(false);
  });

  it("trims text values", () => {
    expect(validateFactValue(fieldByKey("industry")!, "  Retail ")).toEqual({
      ok: true,
      value: "Retail",
    });
  });

  it("validates products", () => {
    expect(check("products", [{ name: "Plan", price: { amount: 499, currency: "EGP" } }])).toBe(true);
    expect(check("products", [{ name: "Plan" }])).toBe(true);
    expect(check("products", [{ name: "Plan", price: { amount: -1, currency: "EGP" } }])).toBe(false);
    expect(check("products", Array(51).fill({ name: "x" }))).toBe(false);
  });

  it("validates money", () => {
    expect(check("budget", { amount: 20000, currency: "EGP", period: "month" })).toBe(true);
    expect(check("budget", { amount: 20000, currency: "egp", period: "month" })).toBe(false);
    expect(check("budget", { amount: 1, currency: "EGP", period: "week" })).toBe(false);
  });

  it("validates targets", () => {
    expect(check("target", { measure: "leads", amount: 120, period: "month" })).toBe(true);
    expect(check("target", { measure: "leads", amount: 0, period: "month" })).toBe(false);
    expect(check("target", { measure: "fame", amount: 5, period: "month" })).toBe(false);
  });

  it("validates social profile links", () => {
    expect(check("social_profiles", ["https://instagram.com/growpin"])).toBe(true);
    expect(check("social_profiles", ["javascript:alert(1)"])).toBe(false);
    expect(check("social_profiles", ["https://"])).toBe(false);
    expect(check("social_profiles", [])).toBe(false);
  });

  it("validates lists", () => {
    expect(check("competitors", ["a", "b"])).toBe(true);
    expect(check("competitors", Array(51).fill("x"))).toBe(false);
    expect(check("competitors", [1])).toBe(false);
  });

  it("validates countries", () => {
    expect(check("country", "EG")).toBe(true);
    expect(check("country", "ZZ")).toBe(false);
    expect(check("country", "eg")).toBe(false);
  });

  it("rejects null and undefined for every field", () => {
    for (const f of FIELDS) {
      expect(validateFactValue(f, null).ok).toBe(false);
      expect(validateFactValue(f, undefined).ok).toBe(false);
    }
  });

  it("rejects whitespace-only product names and list items", () => {
    expect(check("products", [{ name: "   " }])).toBe(false);
    expect(check("channels", ["Email", "  "])).toBe(false);
  });
});
