import { z } from "zod";

export const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/;

export const agentSettingsSchema = z.object({
  model: z.string().max(100).regex(MODEL_PATTERN),
  maxTokens: z.number().int().min(256).max(32000),
  temperature: z.number().min(0).max(2),
  active: z.boolean(),
});
export type AgentSettings = z.infer<typeof agentSettingsSchema>;

export const promptSchema = z.object({
  body: z.string().refine((s) => s.trim().length > 0 && s.length <= 60000),
  note: z.string().max(500).nullable(),
  activate: z.boolean(),
});
