import { describe, expect, it } from "vitest";
import { fakeTransport } from "@/lib/ai/transport";
import { jsonSchemaFor } from "@/lib/ai/schemas";

async function plan(user: string) {
  const res = await fakeTransport(
    {
      messages: [
        { role: "system", content: "s" },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: jsonSchemaFor("planner") },
    },
    { apiKey: "", signal: new AbortController().signal },
  );
  const content = (res.json as { choices: { message: { content: string } }[] }).choices[0].message.content;
  return JSON.parse(content) as { steps: { agent: string; depends_on: string[] }[]; questions: string[] };
}

describe("fake planner (e2e only)", () => {
  it("plans all ten specialists with no dependencies, so every deliverable type validates", async () => {
    const p = await plan("BRIEF\nGrow leads");
    expect(p.steps.map((s) => s.agent).sort()).toEqual(
      ["analytics", "b2b_sales", "commercial", "content_social", "creative", "crm_automation", "cro", "paid_media", "seo", "strategy"],
    );
    expect(p.steps.every((s) => s.depends_on.length === 0)).toBe(true);
    expect(p.questions).toEqual([]);
  });

  it("asks a question only when the brief contains ASK-QUESTION", async () => {
    const p = await plan("BRIEF\nLaunch. ASK-QUESTION");
    expect(p.questions).toHaveLength(1);
    expect(p.questions[0]).toContain("FAKE-QUESTION");
  });
});
