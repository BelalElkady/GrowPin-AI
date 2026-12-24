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
  it("plans every specialist with no dependencies, so every deliverable type validates", async () => {
    const p = await plan("BRIEF\nGrow leads");
    expect(p.steps.map((s) => s.agent).sort()).toEqual(
      ["analytics", "b2b_sales", "commercial", "content_social", "creative", "crm_automation", "cro", "paid_media", "partnerships", "sales_enablement", "sales_planner", "seo", "strategy"],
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

describe("fake calendar writer (e2e only)", () => {
  it("writes every post it is asked for, with a lead capture on the lead generation ones", async () => {
    const asked = [{ ref: 3, category: "engagement" }, { ref: 4, category: "lead_generation" }];
    const res = await fakeTransport(
      {
        messages: [{ role: "user", content: `CALENDAR PLAN\n\nPOSTS TO WRITE (JSON)\n${JSON.stringify(asked)}` }],
        response_format: { type: "json_schema", json_schema: jsonSchemaFor("calendar") },
      },
      { apiKey: "", signal: new AbortController().signal },
    );
    const { posts } = JSON.parse((res.json as { choices: { message: { content: string } }[] }).choices[0].message.content) as {
      posts: { ref: number; category: string; pinned_comment_ar: string; pinned_comment_en: string }[];
    };
    expect(posts.map((p) => [p.ref, p.category])).toEqual([[3, "engagement"], [4, "lead_generation"]]);
    expect(posts[0].pinned_comment_ar).toBe("");
    expect(posts[1].pinned_comment_ar).toMatch(/[؀-ۿ]/);
    expect(posts[1].pinned_comment_en).toBe("Comment YES");
  });
});
