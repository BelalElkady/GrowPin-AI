import { describe, expect, it } from "vitest";
import { agentSettingsSchema } from "@/lib/admin/validate";

const base = { model: "anthropic/claude-sonnet-5.5", maxTokens: 8000, temperature: 0.5, active: true };

describe("agentSettingsSchema", () => {
  it("accepts anthropic/claude-sonnet-5.5 and meta-llama/llama-3.1-8b-instruct:free", () => {
    expect(agentSettingsSchema.safeParse(base).success).toBe(true);
    expect(agentSettingsSchema.safeParse({ ...base, model: "meta-llama/llama-3.1-8b-instruct:free" }).success).toBe(true);
  });
  it("rejects a model with spaces or no slash", () => {
    expect(agentSettingsSchema.safeParse({ ...base, model: "claude sonnet" }).success).toBe(false);
    expect(agentSettingsSchema.safeParse({ ...base, model: "claude-sonnet" }).success).toBe(false);
  });
  it("rejects max tokens 100 and temperature 2.5", () => {
    expect(agentSettingsSchema.safeParse({ ...base, maxTokens: 100 }).success).toBe(false);
    expect(agentSettingsSchema.safeParse({ ...base, temperature: 2.5 }).success).toBe(false);
  });
});
