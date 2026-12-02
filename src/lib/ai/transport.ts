import type { AiEnv } from "./env";
import { cannedOutput, kindFromSchemaName } from "./schemas";

export type Transport = (
  body: unknown,
  o: { apiKey: string; signal: AbortSignal },
) => Promise<{ status: number; json: unknown }>;

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export const httpTransport: Transport = async (body, { apiKey, signal }) => {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "GrowPin AI",
    },
    body: JSON.stringify(body),
    signal,
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

// E2E only: canned valid output per kind. A planner whose input contains ASK-QUESTION also asks
// one clarification question, so e2e can exercise the waiting state.
export const fakeTransport: Transport = async (body) => {
  const b = body as { response_format?: { json_schema?: { name?: string } }; messages?: { content?: string }[] };
  const kind = kindFromSchemaName(b.response_format?.json_schema?.name ?? "");
  let out: unknown = kind ? cannedOutput(kind) : {};
  if (kind === "planner" && b.messages?.some((m) => m.content?.includes("ASK-QUESTION")))
    out = { ...(out as object), questions: ["FAKE-QUESTION: What is the monthly budget?"] };
  // The calendar writer answers whichever posts its batch lists.
  const asked = kind === "calendar" ? /POSTS TO WRITE \(JSON\)\n(\[[^\n]*\])/.exec(b.messages?.map((m) => m.content).join("\n") ?? "") : null;
  if (asked) {
    const sample = (out as { posts: object[] }).posts[0];
    out = {
      posts: (JSON.parse(asked[1]) as { ref: number; category: string }[]).map(({ ref, category }) => ({
        ...sample,
        ref,
        category,
        pinned_comment_ar: category === "lead_generation" ? "اكتب عايز في التعليقات" : "",
        pinned_comment_en: category === "lead_generation" ? "Comment YES" : "",
      })),
    };
  }
  return {
    status: 200,
    json: {
      choices: [{ message: { content: JSON.stringify(out) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.0001 },
    },
  };
};

export function selectTransport(env: AiEnv): Transport {
  return env.fake ? fakeTransport : httpTransport;
}
