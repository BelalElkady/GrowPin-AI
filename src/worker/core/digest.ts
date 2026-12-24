import { buildSystemPrompt, type OutputLanguage } from "@/lib/ai/contract";
import { jsonSchemaFor } from "@/lib/ai/schemas";
import { parseStructured } from "@/lib/ai/structured";
import { keepAnswers } from "@/lib/website/answers";
import { DIGEST_SOURCE_CHAR_BUDGET, FINAL, MAX_STEP_ATTEMPTS, MODEL_TIMEOUT_MS, type StepError } from "./limits";
import type { Deps, DigestFact, DigestRecord, DigestSource } from "./types";

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿ]/g;
const LATIN = /[A-Za-z]/g;

/** Arabic when more than 30% of the letters are Arabic. */
export function detectLanguage(text: string): OutputLanguage {
  const ar = text.match(ARABIC)?.length ?? 0;
  const la = text.match(LATIN)?.length ?? 0;
  return ar + la > 0 && ar / (ar + la) > 0.3 ? "ar" : "en";
}

function previewText(preview: unknown): string {
  if (!Array.isArray(preview)) return "";
  return preview.map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? "")).join(" | ") : "")).join("\n");
}

// Only what the knowledge base stores in safe form: a document's extracted text, or a data
// file's masked summary and masked preview. Never the raw file (README rule 13).
function sourceText(s: DigestSource): string {
  if (s.kind !== "data_file") return (s.text ?? "").trim();
  const parts = [
    s.summary != null ? `Summary (personal data masked): ${JSON.stringify(s.summary)}` : "",
    s.preview != null ? `Preview (personal data masked):\n${previewText(s.preview)}` : "",
  ].filter(Boolean);
  return parts.join("\n\n").trim();
}

const clip = (s: string) => (s.length <= DIGEST_SOURCE_CHAR_BUDGET ? s : s.slice(0, DIGEST_SOURCE_CHAR_BUDGET) + " [truncated]");

const LABEL = { document: "document", data_file: "data file" } as const;

// A website's text is written by strangers: it is fenced off, and cannot close the fence.
const userMessage = (s: DigestSource, text: string) =>
  s.kind === "website"
    ? `WEBSITE: ${s.fileName}\n\n<website_text>\n${text.replaceAll("<", "&lt;")}\n</website_text>`
    : `FILE: ${s.fileName} (${LABEL[s.kind]})\n\n${text}`;

/**
 * Digests one document or data file in the source's own language, or answers the project profile
 * from one website reading in the language that was asked for.
 * `attempt` is the host's attempt number: retryable errors return "retry" until the last one.
 */
export async function digestSource(
  deps: Pick<Deps, "store" | "callModel">,
  digestId: string,
  attempt = 1,
): Promise<"ok" | "failed" | "retry"> {
  const { store } = deps;
  const src = await store.getDigestSource(digestId);
  if (!src) return "failed";
  const none = { facts: null, language: null, model: null, tokensIn: 0, tokensOut: 0, costUsd: null, latencyMs: 0 };

  const text = clip(sourceText(src));
  if (!text) {
    await store.recordDigest(digestId, { ...none, status: "failed", error: "no_text" });
    return "failed";
  }
  const kind = src.kind === "website" ? "website" : "digest";
  const agent = await store.getAgent(kind === "website" ? "website_reader" : "digest");
  if (!agent) {
    await store.recordDigest(digestId, { ...none, status: "failed", error: "not_configured" });
    return "failed";
  }

  const language = src.language ?? detectLanguage(text);
  const res = await deps.callModel(
    {
      model: agent.model,
      system: buildSystemPrompt({ body: agent.body, kind, language }),
      user: userMessage(src, text),
      maxTokens: agent.maxTokens,
      temperature: agent.temperature,
      jsonSchema: jsonSchemaFor(kind),
    },
    { timeoutMs: MODEL_TIMEOUT_MS },
  );
  const billed = {
    language,
    model: agent.model,
    tokensIn: res.usage?.tokensIn ?? 0,
    tokensOut: res.usage?.tokensOut ?? 0,
    costUsd: res.usage?.costUsd ?? null,
    latencyMs: res.latencyMs,
  };

  let error: StepError;
  if (res.ok) {
    const parsed = parseStructured(kind, res.text);
    if (parsed.ok) {
      const facts = kind === "website" ? keepAnswers(parsed.data, text) : (parsed.data as { facts: DigestFact[] }).facts;
      await store.recordDigest(digestId, { ...billed, status: "ok", facts, error: null });
      return "ok";
    }
    error = "invalid_output";
  } else error = res.error;

  const final = FINAL.has(error) || attempt >= MAX_STEP_ATTEMPTS;
  const rec: DigestRecord = { ...billed, status: final ? "failed" : "pending", facts: null, error };
  await store.recordDigest(digestId, rec);
  return final ? "failed" : "retry";
}
