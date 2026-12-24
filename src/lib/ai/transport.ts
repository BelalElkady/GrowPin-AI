import type { AiEnv } from "./env";
import { MANAGERS } from "@/lib/runs/departments";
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

// Parts of a post for one channel, within that channel's limits.
function channelSample(channel: string, words: number) {
  const tags = (l: "ar" | "en") => {
    const [a, b, c] = l === "ar" ? ["تسويق", "مواقع", "نمو"] : ["Marketing", "Web", "Growth"];
    if (channel === "YouTube") return `${a}, ${b}, ${c}`;
    if (channel === "X") return `#${a}`;
    return `#${a} #${b} #${c}`;
  };
  // An article of about the asked length, using its focus keyword where a real one must.
  const body = (keyword: string, filler: string) => {
    const repeats = Math.max(1, Math.round((words - 30) / filler.split(" ").length));
    return `${keyword}: ${filler}.\n\n## ${keyword} 1\n\n${filler}.\n\n## ${keyword} 2\n\n${filler}.\n\n## ${keyword} 3\n\n${Array.from({ length: repeats }, () => filler).join(" ")}.`;
  };
  const en = "marketing audit";
  const ar = "تدقيق التسويق";
  return {
    hashtags_ar: tags("ar"),
    hashtags_en: tags("en"),
    caption_ar: "فيه فرق كبير بين موقع شكله حلو وموقع بيبيع.",
    caption_en: "FAKE-MODEL-OUTPUT caption for the channel.",
    script_ar: "مشهد ١: صاحب العيادة يفتح الموقع ويسأل.",
    script_en: "Scene 1: the owner opens the site and asks.",
    title_ar: `دليل ${ar}`,
    title_en: `A ${en} guide`,
    meta_description_ar: `خطوات بسيطة لعمل ${ar}.`,
    meta_description_en: `Simple steps for a ${en}.`,
    slug_ar: "marketing-audit-guide",
    slug_en: "marketing-audit-guide",
    focus_keyword_ar: ar,
    focus_keyword_en: en,
    body_ar: body(ar, "هذا نص تجريبي يشرح كيف يراجع الفريق التسويق خطوة خطوة"),
    body_en: body(en, "this sample text explains how a team reviews its work step"),
    sound: "Upbeat trending audio",
  };
}

// The canned writer: the sample post, shaped for the channel, once for each post its batch lists.
export function fakeCalendarAnswer(prompt: string, sample: unknown): unknown {
  const asked = /POSTS TO WRITE \(JSON\)\n(\[[^\n]*\])/.exec(prompt);
  if (!asked) return sample;
  const channel = /CHANNEL GUIDE\n([^\n]+)/.exec(prompt)?.[1];
  const words = Number(/About (\d+) words/.exec(prompt)?.[1] ?? 0);
  const post = (sample as { posts: object[] }).posts[0];
  return {
    posts: (JSON.parse(asked[1]) as { ref: number; category: string }[]).map(({ ref, category }) => ({
      ...post,
      ...(channel ? channelSample(channel, words) : {}),
      ref,
      category,
      pinned_comment_ar: category === "lead_generation" ? "اكتب عايز في التعليقات" : "",
      pinned_comment_en: category === "lead_generation" ? "Comment YES" : "",
    })),
  };
}

type WireCall = { id?: string; function?: { name?: string } };
type WireMessage = { role?: string; content?: unknown; tool_call_id?: string; tool_calls?: WireCall[] };

// E2E only: one canned turn of the account-check agent, chosen by how many tool results the
// conversation already holds. Asks for the profile, then recent posts, then submits findings that
// cite the first post exactly as the last list_recent_posts result reported it.
export function fakeAgentTurn(body: unknown): unknown {
  const b = body as { messages?: WireMessage[]; tool_choice?: unknown };
  const messages = b.messages ?? [];
  const toolMessages = messages.filter((m) => m.role === "tool");
  const turn = (name: string, args: unknown) => ({
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            { id: `fake-call-${toolMessages.length + 1}`, type: "function", function: { name, arguments: JSON.stringify(args) } },
          ],
        },
        finish_reason: "tool_calls",
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.0001 },
  });
  const forced = typeof b.tool_choice === "object" && b.tool_choice !== null;
  if (!forced && toolMessages.length === 0) return turn("get_profile", {});
  if (!forced && toolMessages.length === 1) return turn("list_recent_posts", { limit: 10 });

  // The name of the tool each result answered comes from the assistant message that asked for it.
  const nameOf = new Map<string, string>();
  for (const m of messages)
    for (const c of m.tool_calls ?? []) if (c.id && c.function?.name) nameOf.set(c.id, c.function.name);
  const listed = toolMessages.filter((m) => m.tool_call_id && nameOf.get(m.tool_call_id) === "list_recent_posts").at(-1);
  let first: { id?: unknown; likes?: unknown } | undefined;
  try {
    const json = /^<account_data>([\s\S]*)<\/account_data>$/.exec(String(listed?.content ?? "").trim())?.[1];
    first = (JSON.parse(json ?? "null") as { posts?: { id?: unknown; likes?: unknown }[] } | null)?.posts?.[0];
  } catch {
    first = undefined;
  }
  const id = first?.id === undefined ? null : String(first.id);
  return turn("submit_findings", {
    summary: "FAKE-MODEL-OUTPUT account summary.",
    findings:
      id === null
        ? []
        : [{ text: `FAKE-MODEL-OUTPUT finding: post ${id} had ${String(first?.likes ?? 0)} likes.`, post_ids: [id] }],
    missing: [],
  });
}

// The canned direction: every department the Commercial Director is offered, one step each. Null when
// the planner is a manager, who plans specialists.
function fakeRoute(prompt: string): object | null {
  const offered = /AVAILABLE AGENTS\n([^\n]+)/.exec(prompt)?.[1].split(", ") ?? [];
  if (!prompt.includes("\nDEPARTMENTS (") || !offered.some((a) => a === "commercial" || MANAGERS.some((m) => m === a))) return null;
  return { steps: offered.map((agent) => ({ agent, task: `FAKE-MODEL-OUTPUT direction for ${agent}`, depends_on: [], rationale: "Fake plan" })) };
}

// E2E only: canned valid output per kind. A planner whose input contains ASK-QUESTION also asks
// one clarification question, so e2e can exercise the waiting state.
export const fakeTransport: Transport = async (body) => {
  if ((body as { tools?: unknown }).tools) return { status: 200, json: fakeAgentTurn(body) };
  const b = body as { response_format?: { json_schema?: { name?: string } }; messages?: { content?: string }[] };
  const kind = kindFromSchemaName(b.response_format?.json_schema?.name ?? "");
  let out: unknown = kind ? cannedOutput(kind) : {};
  if (kind === "planner") out = { ...(out as object), ...fakeRoute(b.messages?.map((m) => m.content).join("\n") ?? "") };
  if (kind === "planner" && b.messages?.some((m) => m.content?.includes("ASK-QUESTION")))
    out = { ...(out as object), questions: ["FAKE-QUESTION: What is the monthly budget?"] };
  // The calendar writer answers whichever posts its batch lists.
  if (kind === "calendar") out = fakeCalendarAnswer(b.messages?.map((m) => m.content).join("\n") ?? "", out);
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
