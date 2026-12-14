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

// E2E only: canned valid output per kind. A planner whose input contains ASK-QUESTION also asks
// one clarification question, so e2e can exercise the waiting state.
export const fakeTransport: Transport = async (body) => {
  const b = body as { response_format?: { json_schema?: { name?: string } }; messages?: { content?: string }[] };
  const kind = kindFromSchemaName(b.response_format?.json_schema?.name ?? "");
  let out: unknown = kind ? cannedOutput(kind) : {};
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
