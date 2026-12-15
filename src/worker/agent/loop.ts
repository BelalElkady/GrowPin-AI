import type { z } from "zod";
import type { callModel as CallModel, ChatMessage, ToolCall } from "@/lib/ai/openrouter";
import { analystOutput } from "@/lib/ai/schemas";
import { MetaError } from "@/lib/meta/oauth";
import { MAX_MODEL_TURNS, MAX_TOOL_CALLS, MODEL_TIMEOUT_MS } from "@/worker/core/limits";
import type { PostSummary } from "@/worker/meta/reader";
import { SUBMIT_FINDINGS, type accountTools } from "./account-tools";

// The account check's agent loop: a model turn, then each tool it asked for, then the results back to
// it, until it submits findings that parse. It always ends:
// - at most MAX_TOOL_CALLS tool calls are made; calls past that are answered with an error, unrun;
// - on the last allowed turn (MAX_MODEL_TURNS), once the tool calls are used up, or when the next turn
//   would pass the cost cap, the model is asked once, by name, for submit_findings; if that turn does
//   not give findings that parse, the loop ends without them;
// - a model error ends it without findings;
// - a MetaError of kind `token` from a tool ends it with `expired: true` and no findings (the caller marks
//   the account expired), keeping the usage of every turn so far so their cost is still recorded.

const NUDGE = "Use the tools to read the account, then call submit_findings with your findings.";
const LIMIT_REACHED = "Error: the tool call limit is reached. Call submit_findings with your findings now.";

type Usage = { tokensIn: number; tokensOut: number; costUsd: number | null; latencyMs: number };

export async function runAgentLoop(o: {
  callModel: typeof CallModel;
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  tools: ReturnType<typeof accountTools>;
  costCapUsd: number;
  // The longest one model turn may take; the caller sizes it so MAX_MODEL_TURNS of them fit its time.
  turnTimeoutMs?: number;
}): Promise<{
  expired: boolean;
  output: z.infer<typeof analystOutput> | null;
  turns: number;
  usage: Usage;
  tools: { name: string; ok: boolean; chars: number }[];
  numbers: string[];
  posts: PostSummary[];
  // A post listing reached its last page: the posts cover the account's whole history.
  listEnded: boolean;
  model: string;
}> {
  const messages: ChatMessage[] = [];
  const usage: Usage = { tokensIn: 0, tokensOut: 0, costUsd: null, latencyMs: 0 };
  const log: { name: string; ok: boolean; chars: number }[] = [];
  const numbers: string[] = [];
  const posts = new Map<string, PostSummary>();
  let turns = 0;
  let calls = 0;
  let costliestTurn = 0;
  let listEnded = false;

  const done = (output: z.infer<typeof analystOutput> | null, expired = false) => ({
    expired,
    output,
    turns,
    usage,
    tools: log,
    numbers,
    posts: [...posts.values()],
    listEnded,
    model: o.model,
  });

  for (;;) {
    const force =
      turns === MAX_MODEL_TURNS - 1 || calls >= MAX_TOOL_CALLS || (usage.costUsd ?? 0) + costliestTurn > o.costCapUsd;
    const res = await o.callModel(
      {
        model: o.model,
        system: o.system,
        user: o.user,
        maxTokens: o.maxTokens,
        temperature: o.temperature,
        messages: [...messages],
        tools: o.tools.defs,
        toolChoice: force ? { name: SUBMIT_FINDINGS } : "auto",
      },
      { timeoutMs: o.turnTimeoutMs ?? MODEL_TIMEOUT_MS },
    );
    turns++;
    usage.latencyMs += res.latencyMs;
    if (res.usage) {
      usage.tokensIn += res.usage.tokensIn;
      usage.tokensOut += res.usage.tokensOut;
      if (res.usage.costUsd !== null) {
        usage.costUsd = (usage.costUsd ?? 0) + res.usage.costUsd;
        costliestTurn = Math.max(costliestTurn, res.usage.costUsd);
      }
    }
    if (!res.ok) return done(null);

    messages.push({ role: "assistant", content: res.text || null, toolCalls: res.toolCalls });
    if (res.toolCalls.length === 0) {
      if (force) return done(null);
      messages.push({ role: "user", content: NUDGE });
      continue;
    }

    for (const call of res.toolCalls) {
      // Findings may always be submitted; any other tool only while calls are left and nothing is forced.
      if (call.name !== SUBMIT_FINDINGS && (force || calls >= MAX_TOOL_CALLS)) {
        messages.push({ role: "tool", toolCallId: call.id, content: LIMIT_REACHED });
        continue;
      }
      calls++;
      let r: Awaited<ReturnType<typeof o.tools.run>>;
      try {
        r = await o.tools.run(call);
      } catch (e) {
        if (!(e instanceof MetaError && e.kind === "token")) throw e;
        log.push({ name: call.name, ok: false, chars: 0 });
        return done(null, true);
      }
      log.push({ name: call.name, ok: r.ok, chars: r.content.length });
      numbers.push(...r.numbers);
      if (r.listEnded) listEnded = true;
      for (const p of r.posts) posts.set(p.id, p);
      if (call.name === SUBMIT_FINDINGS && r.ok) return done(submitted(call));
      messages.push({ role: "tool", toolCallId: call.id, content: r.content });
    }
    if (force) return done(null);
  }
}

// The tools have already checked these arguments against the schema.
function submitted(call: ToolCall): z.infer<typeof analystOutput> {
  return analystOutput.parse(JSON.parse(call.arguments));
}
