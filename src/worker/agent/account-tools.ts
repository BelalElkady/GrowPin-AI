import { z } from "zod";
import type { ToolCall, ToolDef } from "@/lib/ai/openrouter";
import { analystOutput, jsonSchemaFor } from "@/lib/ai/schemas";
import { MetaError } from "@/lib/meta/oauth";
import { TOOL_RESULT_CHARS } from "@/worker/core/limits";
import type { AccountReader, PostSummary } from "@/worker/meta/reader";
import { seenNumbers } from "./account-findings";

// The account check's tools. Every one only reads, and only the one connected account its reader holds.
// Arguments are checked here, never trusted. Results reach the model as data: JSON inside <account_data>
// with every `<` escaped, so text from the account (a caption) can never close the block.

// `listEnded` is true when a post listing came back with no next page: the posts read then reach the
// account's oldest post.
export type ToolResult = { content: string; ok: boolean; numbers: string[]; posts: PostSummary[]; listEnded: boolean };

const MAX_POSTS = 30;
const CAPTION_CHARS = 300;
export const SUBMIT_FINDINGS = "submit_findings";

const noArgs = z.strictObject({});
const ARGS = {
  get_profile: noArgs,
  list_recent_posts: z.strictObject({
    limit: z.number().int().min(1).max(MAX_POSTS),
    before: z.string().regex(/^[A-Za-z0-9_=-]{1,200}$/).optional(),
  }),
  get_post_insights: z.strictObject({ post_id: z.string().regex(/^\d{1,40}(_\d{1,40})?$/) }),
  get_account_insights: z.strictObject({ period: z.enum(["week", "days_28"]) }),
  get_past_calendar: noArgs,
};
type ReadTool = keyof typeof ARGS;

const DESCRIPTIONS: Record<ReadTool, string> = {
  get_profile: "The account's handle, name, type, followers and number of posts.",
  list_recent_posts:
    "The newest posts first: id, date, format, the first 300 characters of the caption, likes, comments and views where given. `limit` is 1 to 30; pass a previous answer's `next` as `before` for older posts.",
  get_post_insights: "Insights for one post by its id (reach, views, saves, shares, interactions). null means Meta did not give that number.",
  get_account_insights: "Account totals for the last week or the last 28 days. null means Meta did not give that number.",
  get_past_calendar: "This client's most recent finished GrowPin calendar for the same channel: dates, formats and topics.",
};

const params = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input" }) as object;

// Text that came from the account (a caption, a Page name, a finding quoting them) reaches a model only
// inside <account_data>, with every `<` escaped so it can never close the block.
export const escapeData = (text: string): string => text.replaceAll("<", "\\u003c");
export const wrapData = (text: string): string => `<account_data>${escapeData(text)}</account_data>`;

// Cut by characters after escaping, so a cut never brings a `<` back.
function asData(value: unknown): string {
  const json = escapeData(JSON.stringify(value) ?? "null");
  return `<account_data>${json.slice(0, TOOL_RESULT_CHARS)}</account_data>`;
}

const failed = (message: string): ToolResult => ({ content: `Error: ${message}`, ok: false, numbers: [], posts: [], listEnded: false });

const excerpt = (text: string) => Array.from(text).slice(0, CAPTION_CHARS).join("");

function parseArgs(raw: string): unknown {
  if (raw.trim() === "") return {};
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function accountTools(
  reader: AccountReader,
  past: () => Promise<unknown>,
): { defs: ToolDef[]; run(call: ToolCall): Promise<ToolResult> } {
  const defs: ToolDef[] = [
    ...(Object.keys(ARGS) as ReadTool[]).map((name) => ({
      name,
      description: DESCRIPTIONS[name],
      parameters: params(ARGS[name]),
    })),
    {
      name: SUBMIT_FINDINGS,
      description: "Finish the check: a short summary, 1 to 6 findings each with the post ids it rests on, and what the account lacks data for.",
      parameters: jsonSchemaFor("analyst").schema,
    },
  ];

  async function read(name: ReadTool, args: unknown): Promise<{ data: unknown; posts: PostSummary[]; listEnded?: boolean }> {
    switch (name) {
      case "get_profile":
        return { data: await reader.profile(), posts: [] };
      case "list_recent_posts": {
        const a = args as z.infer<(typeof ARGS)["list_recent_posts"]>;
        const out = await reader.recentPosts(a.limit, a.before);
        const posts = out.posts.slice(0, MAX_POSTS).map((p) => ({ ...p, caption: excerpt(p.caption) }));
        return { data: { posts, next: out.next }, posts, listEnded: out.next === null };
      }
      case "get_post_insights":
        return { data: await reader.postInsights((args as { post_id: string }).post_id), posts: [] };
      case "get_account_insights":
        return { data: await reader.accountInsights((args as { period: "week" | "days_28" }).period), posts: [] };
      case "get_past_calendar":
        return { data: await past(), posts: [] };
    }
  }

  async function run(call: ToolCall): Promise<ToolResult> {
    const args = parseArgs(call.arguments);
    if (args === undefined) return failed("the arguments are not valid JSON.");

    if (call.name === SUBMIT_FINDINGS) {
      const parsed = analystOutput.safeParse(args);
      return parsed.success
        ? { content: "Findings received.", ok: true, numbers: [], posts: [], listEnded: false }
        : failed(`the findings do not match the schema: ${z.prettifyError(parsed.error)}`);
    }

    if (!Object.hasOwn(ARGS, call.name))
      return failed(`there is no such tool. Use one of: ${defs.map((d) => d.name).join(", ")}.`);
    const name = call.name as ReadTool;
    const parsed = ARGS[name].safeParse(args);
    if (!parsed.success) return failed(`bad arguments for ${name}: ${z.prettifyError(parsed.error)}`);

    try {
      const { data, posts, listEnded } = await read(name, parsed.data);
      const content = asData(data);
      return { content, ok: true, numbers: seenNumbers(content), posts, listEnded: listEnded ?? false };
    } catch (e) {
      // A rejected token ends the check (the account is marked expired). Nothing else does, and no
      // error's own message reaches the model: it could hold a URL, and so the token.
      if (e instanceof MetaError && e.kind === "token") throw e;
      return failed(
        e instanceof MetaError ? `Meta did not answer this request (${e.kind}). Try another tool or submit your findings.` : "the tool failed.",
      );
    }
  }

  return { defs, run };
}
