import { describe, expect, it } from "vitest";
import { buildSnapshot, renderContext } from "@/worker/core/context";
import { CONTEXT_CHAR_BUDGET } from "@/worker/core/limits";
import type { ClientKnowledge } from "@/worker/core/types";
import { EMPTY_KNOWLEDGE } from "./worker-fake-store";

const k = (over: Partial<ClientKnowledge>): ClientKnowledge => ({ ...EMPTY_KNOWLEDGE, ...over });

describe("context snapshot", () => {
  it("renders each fact with its source label and lists missing required fields", () => {
    const text = renderContext(
      buildSnapshot(
        k({
          facts: [
            { field: "industry", value: "Dental clinics", source: "verified" },
            { field: "channels", value: ["Instagram", "Google Ads"], source: "client_provided" },
            { field: "objectives", value: null, source: "missing" },
          ],
        }),
        "Grow leads",
        "lead_gen_90",
        [],
      ),
    );
    expect(text).toContain("- Industry: Dental clinics [Verified]");
    expect(text).toContain("- Channels: Instagram, Google Ads [Client provided]");
    expect(text).toContain("- Objectives: [missing]");
    expect(text).toContain("- Company: [missing]");
    expect(text).not.toContain("- Channels: [missing]"); // optional fields are never listed as gaps
  });

  it("lists an optional field only when the person said they do not have it", () => {
    const text = renderContext(buildSnapshot(k({ facts: [{ field: "budget", value: null, source: "missing" }] }), "", "custom", []));
    expect(text).toContain("- Budget: [missing]");
    expect(text).not.toContain("- Target: [missing]");
  });

  it("tells the agents the project's currency, and still renders older snapshots without one", () => {
    const snap = buildSnapshot(k({ facts: [{ field: "currency", value: "SAR", source: "client_provided" }] }), "", "custom", []);
    expect(renderContext(snap)).toContain("Give every amount of money in SAR");
    expect(renderContext({ ...snap, currency: undefined })).not.toContain("MONEY");
  });

  it("prefers an ok digest over raw document text", () => {
    const text = renderContext(
      buildSnapshot(
        k({
          documents: [
            {
              id: "d1",
              fileName: "brand.pdf",
              text: "RAW-DOCUMENT-TEXT",
              digest: [{ text: "Founded in 2015", source: { page: 2, sheet: null, column: null, url: null } }],
            },
            { id: "d2", fileName: "notes.txt", text: "Plain notes", digest: null },
          ],
        }),
        "",
        "custom",
        [],
      ),
    );
    expect(text).toContain("brand.pdf");
    expect(text).toContain("Founded in 2015 (page 2)");
    expect(text).not.toContain("RAW-DOCUMENT-TEXT");
    expect(text).toContain("Plain notes");
  });

  it("uses only the stored masked summary and preview of data files", () => {
    const text = renderContext(
      buildSnapshot(
        k({
          dataFiles: [
            {
              id: "f1",
              fileName: "leads.csv",
              kind: "crm",
              periodStart: "2026-01-01",
              periodEnd: "2026-03-31",
              summary: { rowCount: 2, columns: [{ name: "Email", type: "text", masked: true, distinct: 2 }, { name: "Spend", type: "number", masked: false, total: 120 }] },
              preview: [["Email", "Spend"], ["•••", "100"], ["•••", "20"]],
              digest: null,
            },
          ],
        }),
        "",
        "custom",
        [],
      ),
    );
    expect(text).toContain("leads.csv");
    expect(text).toContain("Spend");
    expect(text).toContain("2026-01-01");
    expect(text).not.toContain("@");
  });

  it("says plainly when no documents, data files or website were provided", () => {
    const text = renderContext(buildSnapshot(EMPTY_KNOWLEDGE, "", "custom", []));
    expect(text).toContain("No documents were provided.");
    expect(text).toContain("No data files were provided.");
    expect(text).toContain("No website was provided.");
  });

  it("stays within CONTEXT_CHAR_BUDGET and marks truncation", () => {
    const big = (c: string) => c.repeat(50_000);
    const text = renderContext(
      buildSnapshot(
        k({
          documents: [
            { id: "a", fileName: "a.txt", text: big("a"), digest: null },
            { id: "b", fileName: "b.txt", text: big("b"), digest: null },
          ],
          website: { url: "https://example.com", fetchedAt: "2026-11-01T00:00:00Z", text: big("w") },
        }),
        "Brief",
        "custom",
        [],
      ),
    );
    expect(text.length).toBeLessThanOrEqual(CONTEXT_CHAR_BUDGET);
    expect(text).toContain("[truncated]");
    // proportional: both documents keep a comparable share
    const a = text.split("a").length;
    const b = text.split("b").length;
    expect(Math.abs(a - b) / Math.max(a, b)).toBeLessThan(0.05);
    expect(text).toContain("Brief");
  });

  it("keeps the brief and requested agents when many wide data files fill the budget", () => {
    const wide = Array.from({ length: 12 }, (_, i) => ({
      id: `f${i}`,
      fileName: `export-${i}.csv`,
      kind: "crm",
      periodStart: null,
      periodEnd: null,
      summary: { rowCount: 9, columns: Array.from({ length: 200 }, (_, c) => ({ name: `column_${c}_xxxxxxxx`, type: "text", masked: false, distinct: c })) },
      preview: Array.from({ length: 21 }, () => Array.from({ length: 60 }, () => "cell-value-xx")),
      digest: null,
    }));
    const text = renderContext(buildSnapshot(k({ dataFiles: wide }), "BRIEF-MUST-SURVIVE", "custom", ["seo"]));
    expect(text.length).toBeLessThanOrEqual(CONTEXT_CHAR_BUDGET);
    expect(text).toContain("BRIEF-MUST-SURVIVE");
    expect(text).toContain("REQUESTED AGENTS\nseo");
    expect(text).toContain("export-11.csv");
  });

  it("lists the brief and the requested agents", () => {
    const text = renderContext(buildSnapshot(EMPTY_KNOWLEDGE, "Launch in Riyadh", "custom", ["seo", "cro"]));
    expect(text).toContain("Launch in Riyadh");
    expect(text).toContain("seo, cro");
  });

  it("snapshot is JSON round-trippable", () => {
    const s = buildSnapshot(
      k({ facts: [{ field: "industry", value: "Retail", source: "verified" }], website: { url: "https://x.co", fetchedAt: "2026-11-01T00:00:00Z", text: "Hi" } }),
      "B",
      "lead_gen_90",
      ["seo"],
    );
    const copy = JSON.parse(JSON.stringify(s));
    expect(copy).toEqual(s);
    expect(renderContext(copy)).toBe(renderContext(s));
  });
});
