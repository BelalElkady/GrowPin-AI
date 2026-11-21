import { describe, expect, it } from "vitest";
import { detectPersonalColumns, summariseTable } from "@/lib/files/mask";

const t = {
  headers: ["Campaign name", "Ad set name", "Impressions", "Email", "Phone", "الاسم", "Contact", "Spend", "Date"],
  rows: [
    ["Summer", "Lookalike", "12345678", "a@x.com", "+20 100 123 4567", "سارة", "01012345678", "1,200.50", "2026-10-01"],
    ["Winter", "Retarget", "23456789", "b@y.com", "(02) 2345-6789", "محمد", "01198765432", "800", "2026-10-31"],
  ],
};

describe("detectPersonalColumns", () => {
  it("flags personal headers and value patterns but not campaign metrics", () => {
    expect(detectPersonalColumns(t)).toEqual([3, 4, 5, 6]);
  });

  it("normalises header spacing, case, underscores and hyphens", () => {
    const table = { headers: ["  Full_Name ", "E-Mail", "Phone-Number", "Clicks"], rows: [["x", "y", "z", "1"]] };
    expect(detectPersonalColumns(table)).toEqual([0, 1, 2]);
  });

  it("does not flag long digit runs without a phone prefix or separator", () => {
    const table = { headers: ["Impressions"], rows: [["12345678"], ["23456789"]] };
    expect(detectPersonalColumns(table)).toEqual([]);
  });
});

describe("summariseTable", () => {
  it("summarises columns and never leaks masked values", () => {
    const { summary, preview } = summariseTable(t, [3, 4, 5, 6]);
    expect(summary.rowCount).toBe(2);
    expect(summary.columns[2]).toMatchObject({ name: "Impressions", type: "number", total: 35802467, masked: false });
    expect(summary.columns[7]).toMatchObject({ type: "number", total: 2000.5 });
    expect(summary.columns[8]).toMatchObject({ type: "date", min: "2026-10-01", max: "2026-10-31" });
    expect(summary.columns[3]).toEqual({ name: "Email", type: "text", masked: true, distinct: 2 });
    const out = JSON.stringify({ summary, preview });
    for (const raw of ["a@x.com", "+20 100 123 4567", "سارة", "01012345678", "(02) 2345-6789"]) {
      expect(out).not.toContain(raw);
    }
    expect(preview[1][3]).toBe("•••");
    expect(preview).toHaveLength(3);
  });

  it("masks a header that is itself personal data", () => {
    const table = { headers: ["owner@x.com", "Clicks"], rows: [["owner@x.com", "5"]] };
    const { summary, preview } = summariseTable(table, detectPersonalColumns(table));
    expect(JSON.stringify({ summary, preview })).not.toContain("owner@x.com");
  });

  it("masks an Arabic-text header that is personal data", () => {
    const table = { headers: ["سارة أحمد", "Clicks"], rows: [["سارة أحمد", "5"]] };
    const { summary, preview } = summariseTable(table, [0]);
    expect(JSON.stringify({ summary, preview })).not.toContain("سارة");
  });

  it("limits the preview to the header plus 20 rows", () => {
    const rows = Array.from({ length: 30 }, (_, i) => [String(i)]);
    expect(summariseTable({ headers: ["n"], rows }, []).preview).toHaveLength(21);
  });

  it("types D/M/YYYY dates and treats mixed columns as text", () => {
    const table = { headers: ["d", "m"], rows: [["5/10/2026", "1"], ["20/10/2026", "x"]] };
    const { summary } = summariseTable(table, []);
    expect(summary.columns[0]).toMatchObject({ type: "date", min: "2026-10-05", max: "2026-10-20" });
    expect(summary.columns[1]).toMatchObject({ type: "text", distinct: 2 });
  });
});
