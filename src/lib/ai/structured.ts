import type { z } from "zod";
import { outputSchemaFor, type AgentKind } from "./schemas";

export type Parsed = { ok: true; data: unknown } | { ok: false; error: "invalid_output"; issues: string[] };

function candidate(text: string): string | null {
  // A strict-mode answer is the JSON object itself: try that first, so a code fence inside a
  // Markdown narrative cannot be mistaken for the wrapper.
  const whole = text.trim();
  if (whole.startsWith("{") && whole.endsWith("}")) {
    try {
      JSON.parse(whole);
      return whole;
    } catch {
      // fall through to the tolerant extraction
    }
  }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) return fence[1].trim();
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  return a >= 0 && b > a ? text.slice(a, b + 1) : null;
}

// Tolerates a fenced block or prose around one JSON object; everything else is invalid_output.
export function parseStructured(kind: AgentKind, text: string, schema: z.ZodType = outputSchemaFor(kind)): Parsed {
  const raw = candidate(text);
  if (!raw) return { ok: false, error: "invalid_output", issues: ["no JSON object found"] };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid_output", issues: ["not valid JSON"] };
  }
  const r = schema.safeParse(json);
  if (r.success) return { ok: true, data: r.data };
  return {
    ok: false,
    error: "invalid_output",
    issues: r.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
  };
}
