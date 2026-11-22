import { describe, expect, it } from "vitest";
import { fakeTransport } from "@/lib/ai/transport";
import { AGENT_KINDS, cannedOutput, jsonSchemaFor, outputSchemaFor } from "@/lib/ai/schemas";
import { parseStructured } from "@/lib/ai/structured";

describe("structured output", () => {
  it.each(AGENT_KINDS)("cannedOutput(%s) passes its own schema", (kind) => {
    expect(outputSchemaFor(kind).safeParse(cannedOutput(kind)).success).toBe(true);
    expect(parseStructured(kind, JSON.stringify(cannedOutput(kind))).ok).toBe(true);
  });

  it("parses JSON inside a json code fence with prose around it", () => {
    const text = "Here you go:\n```json\n" + JSON.stringify(cannedOutput("qa")) + "\n```\nHope that helps.";
    expect(parseStructured("qa", text).ok).toBe(true);
  });

  it("parses a bare object with a sentence before it", () => {
    expect(parseStructured("digest", "Sure. " + JSON.stringify(cannedOutput("digest"))).ok).toBe(true);
  });

  it("rejects invalid JSON as invalid_output", () => {
    expect(parseStructured("qa", '{"verdict": "pass",')).toMatchObject({ ok: false, error: "invalid_output" });
    expect(parseStructured("qa", "no json here")).toMatchObject({ ok: false, error: "invalid_output" });
  });

  const metricBase = { label: "L", value: null, unit: null, period: null, source: { kind: "none", ref: null }, rationale: null, needs: null };
  const withMetric = (m: object) => ({
    narrative: "n",
    data: { metrics: [{ ...metricBase, ...m }] },
  });

  it("rejects a metric with origin unknown and no needs", () => {
    expect(parseStructured("specialist", JSON.stringify(withMetric({ origin: "unknown" }))).ok).toBe(false);
    expect(parseStructured("specialist", JSON.stringify(withMetric({ origin: "unknown", needs: "ad spend" }))).ok).toBe(true);
  });

  it("rejects a target metric without a rationale", () => {
    expect(parseStructured("specialist", JSON.stringify(withMetric({ origin: "target" }))).ok).toBe(false);
  });

  it("rejects a roadmap item that ends before it starts", () => {
    const bad = { narrative: "n", data: { roadmap: [{ workstream: "w", item: "i", start_week: 5, end_week: 2, owner: "o", depends_on: null }] } };
    expect(parseStructured("specialist", JSON.stringify(bad)).ok).toBe(false);
  });

  it("rejects a qa verdict outside pass, needs_revision and blocked", () => {
    const bad = { verdict: "maybe", summary: "s", issues: [], number_checks: [] };
    expect(parseStructured("qa", JSON.stringify(bad)).ok).toBe(false);
  });

  it("jsonSchemaFor returns a named object schema for every kind", () => {
    for (const kind of AGENT_KINDS) {
      const j = jsonSchemaFor(kind);
      expect(j.name).toBe(`growpin_${kind}`);
      expect(j.schema).toMatchObject({ type: "object" });
    }
  });

  it("the fake transport returns canned output for the requested schema name", async () => {
    const res = await fakeTransport(
      { response_format: { json_schema: { name: "growpin_qa" } } },
      { apiKey: "x", signal: new AbortController().signal },
    );
    const content = (res.json as { choices: { message: { content: string } }[] }).choices[0].message.content;
    expect(content).toContain("FAKE-MODEL-OUTPUT");
  });

  it("parses a whole-text JSON object whose narrative contains a code fence", () => {
    const fence = "```";
    const out = { narrative: ["UTM example:", fence, "utm_source=meta", fence, "Done."].join("\n"), data: {} };
    expect(parseStructured("specialist", JSON.stringify(out)).ok).toBe(true);
  });

  it("the wire schema contains no keywords the providers reject, but keeps a field named format", () => {
    const banned = new Set(["$schema", "minLength", "maxLength", "minimum", "maximum", "multipleOf", "pattern", "format"]);
    const bad: string[] = [];
    const walk = (node: unknown, path: string, isPropertyMap: boolean) => {
      if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`, false));
      if (!node || typeof node !== "object") return;
      for (const [k, v] of Object.entries(node)) {
        if (!isPropertyMap && banned.has(k)) bad.push(`${path}.${k}`);
        walk(v, `${path}.${k}`, !isPropertyMap && k === "properties");
      }
    };
    for (const kind of AGENT_KINDS) walk(jsonSchemaFor(kind).schema, kind, false);
    expect(bad).toEqual([]);
    expect(JSON.stringify(jsonSchemaFor("specialist").schema)).toContain('"format":{"type":"string"}');
  });
});
