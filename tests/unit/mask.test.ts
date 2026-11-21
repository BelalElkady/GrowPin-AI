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

const detectOne = (header: string, values: string[]) =>
  detectPersonalColumns({ headers: [header], rows: values.map((v) => [v]) });

describe("phone value rule leaves metrics visible", () => {
  it.each(["0.58620689655", "0.0123456789", "0.30000000000000004", "-12345678", "(12345678)", "12 345 678"])(
    "does not mask %s",
    (v) => {
      expect(detectOne("Metric", [v, v, v])).toEqual([]);
    },
  );

  it.each(["01012345678", "+201012345678", "(02) 2345-6789", "+20 100 123 4567", "010-123-4567", "0100 123 4567"])(
    "still masks %s",
    (v) => {
      expect(detectOne("Metric", [v, v, v])).toEqual([0]);
    },
  );
});

describe("header and value normalisation", () => {
  const personalHeaders = [
    "الإسم", "إسم", "الأسم", "اسمـ", "الاسْم", "\u200Fالاسم", "Phone\u200B", "Customer", "Contact",
    "Mobile No.", "Phone 1", "WhatsApp Number", "رقم الجوال", "الموبايل", "الاسم بالكامل",
    "Full Name", "Customer Name", "Email Address",
  ];
  it.each(personalHeaders)("masks header %j regardless of values", (h) => {
    expect(detectOne(h, ["1012345678", "201012345678"])).toEqual([0]);
    const table = { headers: [h], rows: [["1012345678"], ["201012345678"]] };
    const { summary, preview } = summariseTable(table, detectPersonalColumns(table));
    const out = JSON.stringify({ summary, preview });
    expect(out).not.toContain("1012345678");
  });

  it.each(["Campaign name", "Ad set name", "Product name", "Page name", "اسم الحملة", "Impressions"])(
    "keeps header %j visible",
    (h) => {
      expect(detectOne(h, ["abc", "def"])).toEqual([]);
    },
  );

  it("detects Arabic-Indic and Persian digit phones and numeric-looking emails by value", () => {
    expect(detectOne("Col", ["٠١٠١٢٣٤٥٦٧٨", "٠١١٩٨٧٦٥٤٣٢"])).toEqual([0]);
    expect(detectOne("Col", ["۰۱۰۱۲۳۴۵۶۷۸"])).toEqual([0]);
    expect(detectOne("Col", ["12345678@x.com", "99999999@y.org"])).toEqual([0]);
  });
});

describe("metric headers stay visible", () => {
  const metricHeaders = [
    "Email Opens", "Email Clicks", "Email Sends", "Phone Calls", "Calls from phone", "Mobile Users",
    "Mobile Impressions", "Mobile App Installs", "WhatsApp Clicks", "Device: mobile", "Mail Campaign",
    "Tel Aviv", "مكالمات الهاتف", "نقرات واتساب",
  ];
  it.each(metricHeaders)("keeps %j with a numeric total", (h) => {
    const table = { headers: [h], rows: [["12345678"], ["23456789"]] };
    const personal = detectPersonalColumns(table);
    expect(personal).toEqual([]);
    expect(summariseTable(table, personal).summary.columns[0]).toMatchObject({ type: "number", total: 35802467 });
  });

  it("still masks the bare personal headers and value-detected emails under metric headers", () => {
    expect(detectOne("Email", ["1"])).toEqual([0]);
    expect(detectOne("Phone", ["1"])).toEqual([0]);
    expect(detectOne("Email Opens", ["a@x.com", "b@y.com"])).toEqual([0]);
  });

  it.each([
    "Name (Arabic)", "Full Name (EN)", "الاسم الثلاثي", "اسم العائلة", "اسم الشخص", "Address Line 1", "الواتساب",
    "Tel", "Tel No", "Mail",
  ])("masks %j", (h) => {
    expect(detectOne(h, ["x"])).toEqual([0]);
  });
});

describe("metric words in brackets do not hide name columns", () => {
  it.each([
    "Customer Name (Campaign)", "Full Name (Click to Call)", "Lead Name - Campaign", "Name (Device owner)",
    "اسم العميل (حملة)",
  ])("masks %j", (h) => {
    expect(detectOne(h, ["x"])).toEqual([0]);
  });

  it.each(["Campaign name (Name)", "Ad set name - Customer"])("keeps %j visible", (h) => {
    expect(detectOne(h, ["x"])).toEqual([]);
  });
});
