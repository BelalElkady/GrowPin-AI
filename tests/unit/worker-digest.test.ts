import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import { detectLanguage, digestSource } from "@/worker/core/digest";
import { DIGEST_SOURCE_CHAR_BUDGET } from "@/worker/core/limits";
import type { DigestFact, DigestSource } from "@/worker/core/types";
import { createFakeStore, modelError, okJson, scriptedModel } from "./worker-fake-store";

const DOC: DigestSource = { digestId: "g1", kind: "document", fileName: "brand.pdf", text: "Founded in 2015 in Cairo.", summary: null, preview: null };
const DATA: DigestSource = {
  digestId: "g2",
  kind: "data_file",
  fileName: "leads.csv",
  text: null,
  summary: { rowCount: 2, columns: [{ name: "Email", type: "text", masked: true, distinct: 2 }, { name: "Spend", type: "number", masked: false, total: 120 }] },
  preview: [["Email", "Spend"], ["•••", "100"], ["•••", "20"]],
};

describe("detectLanguage", () => {
  it("detects Arabic and English sources", () => {
    expect(detectLanguage("عيادة أسنان في القاهرة تقدم خدمات التجميل")).toBe("ar");
    expect(detectLanguage("A dental clinic in Cairo")).toBe("en");
    expect(detectLanguage("Sahel Smile عيادة أسنان في القاهرة")).toBe("ar");
    expect(detectLanguage("Quarterly report 2026 with one word عربي and lots of English text around it")).toBe("en");
    expect(detectLanguage("")).toBe("en");
  });
});

describe("digestSource", () => {
  it("digests a data file from its masked summary only", async () => {
    const f = createFakeStore({ digests: [DATA] });
    const m = scriptedModel([okJson(cannedOutput("digest"))]);
    expect(await digestSource({ store: f.store, callModel: m.fn }, "g2")).toBe("ok");
    const user = m.requests[0].user;
    expect(user).toContain("leads.csv");
    expect(user).toContain("Spend");
    expect(user).not.toContain("@");
  });

  it("records ok with facts and an ai_call", async () => {
    const f = createFakeStore({ digests: [DOC] });
    const m = scriptedModel([okJson(cannedOutput("digest"), 0.0007)]);
    expect(await digestSource({ store: f.store, callModel: m.fn }, "g1")).toBe("ok");
    expect(f.digests.get("g1")).toMatchObject({ status: "ok", language: "en", model: "test/model", costUsd: 0.0007 });
    expect((f.digests.get("g1")!.facts as DigestFact[])[0].text).toBe("FAKE-MODEL-OUTPUT fact");
    expect(f.calls).toEqual([expect.objectContaining({ purpose: "digest", costUsd: 0.0007 })]);
    expect(m.requests[0].user).toContain("Founded in 2015");
    expect(m.requests[0].system.startsWith("PROMPT-digest")).toBe(true);
  });

  it("writes an Arabic source's digest in Arabic", async () => {
    const f = createFakeStore({ digests: [{ ...DOC, text: "تأسست العيادة عام 2015 في القاهرة" }] });
    const m = scriptedModel([okJson(cannedOutput("digest"))]);
    await digestSource({ store: f.store, callModel: m.fn }, "g1");
    expect(m.requests[0].system).toContain("Modern Standard Arabic");
    expect(f.digests.get("g1")!.language).toBe("ar");
  });

  it("caps the source text", async () => {
    const f = createFakeStore({ digests: [{ ...DOC, text: "x".repeat(DIGEST_SOURCE_CHAR_BUDGET * 2) }] });
    const m = scriptedModel([okJson(cannedOutput("digest"))]);
    await digestSource({ store: f.store, callModel: m.fn }, "g1");
    expect(m.requests[0].user.length).toBeLessThan(DIGEST_SOURCE_CHAR_BUDGET + 500);
  });

  it("records failed on a final error and retry on a retryable one", async () => {
    const f = createFakeStore({ digests: [DOC] });
    const deps = (r: ReturnType<typeof modelError>) => ({ store: f.store, callModel: scriptedModel([r]).fn });
    expect(await digestSource(deps(modelError("credits")), "g1")).toBe("failed");
    expect(f.digests.get("g1")).toMatchObject({ status: "failed", error: "credits" });
    expect(await digestSource(deps(modelError("rate_limited", 0.001)), "g1", 1)).toBe("retry");
    expect(f.digests.get("g1")).toMatchObject({ status: "pending", error: "rate_limited" });
    expect(await digestSource(deps(modelError("rate_limited")), "g1", 3)).toBe("failed");
    expect(f.digests.get("g1")).toMatchObject({ status: "failed", error: "rate_limited" });
  });

  it("fails without a model call when the source has no text", async () => {
    const f = createFakeStore({ digests: [{ ...DOC, text: "   " }] });
    const m = scriptedModel([]);
    expect(await digestSource({ store: f.store, callModel: m.fn }, "g1")).toBe("failed");
    expect(m.requests).toHaveLength(0);
    expect(f.digests.get("g1")).toMatchObject({ status: "failed", error: "no_text", model: null });
  });

  it("treats an unknown digest as done", async () => {
    const f = createFakeStore();
    expect(await digestSource({ store: f.store, callModel: scriptedModel([]).fn }, "nope")).toBe("failed");
  });
});
