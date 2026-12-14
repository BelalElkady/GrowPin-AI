import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, rpc }),
}));

import { startRunAction } from "@/lib/runs/actions";

const CLIENT = "11111111-1111-1111-1111-111111111111";
const answers = { channel: "linkedin", audience: "", length: "2w", per_week: 2, article_length: null, language: "en", designer_notes: false, image_prompts: false, summary: false, review: true };
const old = { platforms: ["linkedin"], length: "2w", per_week: 2, language: "en", designer_notes: false, image_prompts: false, summary: false, review: true };
const calendar = { typeKey: "content_calendar", language: "en", brief: "", requested: [], calendar: answers };

beforeEach(() => rpc.mockReset().mockResolvedValue({ data: "33333333-3333-3333-3333-333333333333", error: null }));

describe("starting a content calendar", () => {
  it("sends the answers with the run", async () => {
    expect((await startRunAction("en", CLIENT, calendar)).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("start_run", expect.objectContaining({ _options: answers }));
  });

  it("refuses a calendar with a question unanswered, and answers on anything else", async () => {
    for (const bad of [{ ...calendar, calendar: undefined }, { ...calendar, calendar: { ...answers, channel: undefined } }, { ...calendar, typeKey: "custom" }])
      expect(await startRunAction("en", CLIENT, bad)).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses the old answers", async () => {
    expect(await startRunAction("en", CLIENT, { ...calendar, calendar: old })).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sends no answers for another deliverable", async () => {
    await startRunAction("en", CLIENT, { typeKey: "custom", language: "en", brief: "", requested: [] });
    expect(rpc.mock.calls[0][1]).not.toHaveProperty("_options");
  });
});
