import { describe, expect, it } from "vitest";
import { callModel, type ChatMessage, type ModelRequest, type ToolDef } from "@/lib/ai/openrouter";
import { fakeAgentTurn, fakeTransport, type Transport } from "@/lib/ai/transport";

const env = { apiKey: "sk-or-secret-123", fake: false };
const base: ModelRequest = { model: "a/b", system: "sys", user: "hi", maxTokens: 500, temperature: 0.4 };

const tools: ToolDef[] = [
  {
    name: "list_recent_posts",
    description: "Recent posts",
    parameters: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 30 }, format: { type: "string" } },
      required: ["limit"],
    },
  },
  { name: "submit_findings", description: "Finish", parameters: { type: "object", properties: {} } },
];

const history: ChatMessage[] = [
  { role: "assistant", content: null, toolCalls: [{ id: "c1", name: "list_recent_posts", arguments: '{"limit":5}' }] },
  { role: "tool", toolCallId: "c1", content: "<account_data>{}</account_data>" },
  { role: "user", content: "continue" },
];

function recorder(json: unknown, status = 200) {
  type Sent = { tools: unknown[]; tool_choice?: unknown; response_format?: unknown; messages: unknown[] };
  const calls: Sent[] = [];
  const t: Transport = async (body) => {
    calls.push(body as Sent);
    return { status, json };
  };
  return { t, calls };
}

const completion = (message: Record<string, unknown>, finish = "stop") => ({
  choices: [{ message, finish_reason: finish }],
  usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 },
});

describe("callModel with tools", () => {
  it("sends tools, a named tool_choice and the history in order, without response_format", async () => {
    const r = recorder(completion({ content: "x" }));
    await callModel(
      {
        ...base,
        jsonSchema: { name: "ignored", schema: {} },
        messages: history,
        tools,
        toolChoice: { name: "submit_findings" },
      },
      { transport: r.t, env },
    );
    const body = r.calls[0];
    expect(body.response_format).toBeUndefined();
    expect(body.tool_choice).toEqual({ type: "function", function: { name: "submit_findings" } });
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "c1", type: "function", function: { name: "list_recent_posts", arguments: '{"limit":5}' } }],
      },
      { role: "tool", tool_call_id: "c1", content: "<account_data>{}</account_data>" },
      { role: "user", content: "continue" },
    ]);
    expect(body.tools).toHaveLength(2);
    expect(body.tools[0]).toEqual({
      type: "function",
      function: {
        name: "list_recent_posts",
        description: "Recent posts",
        // sanitized: minimum/maximum removed, a property called "format" kept
        parameters: {
          type: "object",
          properties: { limit: { type: "integer" }, format: { type: "string" } },
          required: ["limit"],
        },
      },
    });
  });

  it("sends tool_choice auto as the string auto and omits it when unset", async () => {
    const a = recorder(completion({ content: "x" }));
    await callModel({ ...base, tools, toolChoice: "auto" }, { transport: a.t, env });
    expect(a.calls[0].tool_choice).toBe("auto");
    const b = recorder(completion({ content: "x" }));
    await callModel({ ...base, tools }, { transport: b.t, env });
    expect("tool_choice" in b.calls[0]).toBe(false);
  });

  it("returns scripted tool calls as toolCalls", async () => {
    const r = recorder(
      completion(
        {
          content: null,
          tool_calls: [
            { id: "c9", type: "function", function: { name: "get_profile", arguments: "{}" } },
            { id: "c10", type: "function", function: { name: "list_recent_posts", arguments: '{"limit":10}' } },
          ],
        },
        "tool_calls",
      ),
    );
    const out = await callModel({ ...base, tools }, { transport: r.t, env });
    expect(out).toMatchObject({
      ok: true,
      text: "",
      toolCalls: [
        { id: "c9", name: "get_profile", arguments: "{}" },
        { id: "c10", name: "list_recent_posts", arguments: '{"limit":10}' },
      ],
      usage: { tokensIn: 10, tokensOut: 5, costUsd: 0.001 },
    });
  });

  it("keeps the text next to tool calls", async () => {
    const r = recorder(
      completion(
        { content: "looking", tool_calls: [{ id: "c1", type: "function", function: { name: "get_profile", arguments: "{}" } }] },
        "stop",
      ),
    );
    const out = await callModel({ ...base, tools }, { transport: r.t, env });
    expect(out).toMatchObject({ ok: true, text: "looking", toolCalls: [{ id: "c1" }] });
  });

  it.each([
    ["missing id", { type: "function", function: { name: "get_profile", arguments: "{}" } }],
    ["missing name", { id: "c1", type: "function", function: { arguments: "{}" } }],
    ["missing function", { id: "c1", type: "function" }],
    ["non-string arguments", { id: "c1", type: "function", function: { name: "get_profile", arguments: {} } }],
    ["not an object", "oops"],
  ])("a malformed tool call (%s) is invalid_output", async (_n, call) => {
    const r = recorder(completion({ content: null, tool_calls: [call] }, "tool_calls"));
    const out = await callModel({ ...base, tools }, { transport: r.t, env });
    expect(out).toMatchObject({ ok: false, error: "invalid_output" });
  });

  it("finish_reason tool_calls without any tool call is invalid_output", async () => {
    const r = recorder(completion({ content: null }, "tool_calls"));
    const out = await callModel({ ...base, tools }, { transport: r.t, env });
    expect(out).toMatchObject({ ok: false, error: "invalid_output" });
  });

  it("empty content with no tool calls is invalid_output", async () => {
    const r = recorder(completion({ content: "  " }));
    const out = await callModel({ ...base, tools }, { transport: r.t, env });
    expect(out).toMatchObject({ ok: false, error: "invalid_output" });
  });

  it("a call without messages or tools sends the same body as before and returns toolCalls: []", async () => {
    const r = recorder(completion({ content: "{}" }));
    const out = await callModel(
      { ...base, jsonSchema: { name: "growpin_digest", schema: { type: "object" } } },
      { transport: r.t, env },
    );
    expect(r.calls[0]).toEqual({
      model: "a/b",
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "hi" },
      ],
      max_tokens: 500,
      temperature: 0.4,
      provider: { data_collection: "deny" },
      usage: { include: true },
      response_format: {
        type: "json_schema",
        json_schema: { name: "growpin_digest", strict: true, schema: { type: "object" } },
      },
    });
    expect(out).toMatchObject({ ok: true, text: "{}", toolCalls: [] });
  });
});

describe("fakeAgentTurn", () => {
  const posts = { posts: [{ id: "17900", likes: 42 }, { id: "17901", likes: 7 }] };
  const postsContent = `<account_data>${JSON.stringify(posts).replaceAll("<", "\\u003c")}</account_data>`;
  const call = (id: string, name: string, args = "{}") => ({ id, type: "function", function: { name, arguments: args } });
  const asst = (...calls: ReturnType<typeof call>[]) => ({ role: "assistant", content: null, tool_calls: calls });
  const messages = (...rest: unknown[]) => [{ role: "system", content: "s" }, { role: "user", content: "u" }, ...rest];
  const turn = (body: unknown) =>
    (fakeAgentTurn(body) as { choices: { message: { tool_calls: { id: string; function: { name: string; arguments: string } }[] }; finish_reason: string }[] })
      .choices[0];

  it("calls get_profile first", () => {
    const c = turn({ tools: [{}], messages: messages() });
    expect(c.finish_reason).toBe("tool_calls");
    expect(c.message.tool_calls).toHaveLength(1);
    expect(c.message.tool_calls[0].function.name).toBe("get_profile");
  });

  it("calls list_recent_posts with limit 10 second", () => {
    const c = turn({
      tools: [{}],
      messages: messages(asst(call("a", "get_profile")), { role: "tool", tool_call_id: "a", content: "<account_data>{}</account_data>" }),
    });
    expect(c.message.tool_calls[0].function.name).toBe("list_recent_posts");
    expect(JSON.parse(c.message.tool_calls[0].function.arguments)).toEqual({ limit: 10 });
  });

  it("then submits findings citing the first post's real id and likes", () => {
    const c = turn({
      tools: [{}],
      messages: messages(
        asst(call("a", "get_profile")),
        { role: "tool", tool_call_id: "a", content: "<account_data>{}</account_data>" },
        asst(call("b", "list_recent_posts", '{"limit":10}')),
        { role: "tool", tool_call_id: "b", content: postsContent },
      ),
    });
    expect(c.message.tool_calls[0].function.name).toBe("submit_findings");
    expect(JSON.parse(c.message.tool_calls[0].function.arguments)).toEqual({
      summary: "FAKE-MODEL-OUTPUT account summary.",
      findings: [{ text: "FAKE-MODEL-OUTPUT finding: post 17900 had 42 likes.", post_ids: ["17900"] }],
      missing: [],
    });
  });

  it("a named toolChoice submits findings straight away", () => {
    const c = turn({
      tools: [{}],
      tool_choice: { type: "function", function: { name: "submit_findings" } },
      messages: messages(
        asst(call("b", "list_recent_posts", '{"limit":10}')),
        { role: "tool", tool_call_id: "b", content: postsContent },
      ),
    });
    expect(c.message.tool_calls[0].function.name).toBe("submit_findings");
    expect(c.message.tool_calls[0].function.arguments).toContain("post 17900 had 42 likes");
  });

  it("matches the posts message by tool_call_id, not by position", () => {
    const c = turn({
      tools: [{}],
      messages: messages(
        asst(call("b", "list_recent_posts", '{"limit":10}'), call("a", "get_profile")),
        { role: "tool", tool_call_id: "b", content: postsContent },
        { role: "tool", tool_call_id: "a", content: "<account_data>{}</account_data>" },
      ),
    });
    expect(c.message.tool_calls[0].function.arguments).toContain("post 17900 had 42 likes");
  });

  it("fakeTransport answers a request with tools through the agent turns", async () => {
    const res = await fakeTransport(
      { tools: [{}], messages: messages() },
      { apiKey: "fake", signal: new AbortController().signal },
    );
    expect(res.status).toBe(200);
    const out = await callModel(
      { ...base, tools },
      { transport: fakeTransport, env: { apiKey: null, fake: true } },
    );
    expect(out).toMatchObject({ ok: true, toolCalls: [{ name: "get_profile" }], usage: { costUsd: 0.0001 } });
  });
});
