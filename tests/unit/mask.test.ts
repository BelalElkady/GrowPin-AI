import { describe, expect, it } from "vitest";
import {
  DETECT_CHAR_BUDGET,
  detectPersonalColumns,
  isEmail,
  isPhone,
  MAX_EMAIL_CHARS,
  MAX_PHONE_CHARS,
  summariseTable,
} from "@/lib/files/mask";
import { parseDataFile } from "@/lib/files/parse-data";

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

describe("hostile values stay linear", () => {
  // "a@a.a.a. ... a.@": the shape that made /^[^\s@]+@[^\s@]+\.[^\s@]+$/ backtrack quadratically
  const adversarial = (chars: number) => "a@" + "a.".repeat(Math.floor((chars - 3) / 2)) + "@";
  const timed = (table: { headers: string[]; rows: string[][] }) => {
    const t0 = Date.now();
    const personal = detectPersonalColumns(table);
    const out = summariseTable(table, personal);
    return { ms: Date.now() - t0, personal, out };
  };

  it("checks a 262 KB email-like CSV cell quickly", async () => {
    const r = await parseDataFile(new TextEncoder().encode("h\n" + adversarial(262_144)), "csv");
    const { ms, personal } = timed(r.ok ? r.table : { headers: [], rows: [] });
    expect(personal).toEqual([]);
    expect(ms).toBeLessThan(2000);
  });

  it("checks a 25 MB email-like CSV cell quickly", async () => {
    const cell = adversarial(25 * 1024 * 1024 - 10);
    for (const h of ["h", "Email"]) {
      const r = await parseDataFile(new TextEncoder().encode(`${h}\n${cell}`), "csv");
      const { ms, personal, out } = timed(r.ok ? r.table : { headers: [], rows: [] });
      expect(personal).toEqual(h === "Email" ? [0] : []); // "Email" is masked by its header
      expect(out.preview[1][0]).toBe(h === "Email" ? "•••" : cell);
      expect(ms).toBeLessThan(2000);
    }
  }, 30_000);

  it("checks 200 sampled 254-character adversarial values quickly", () => {
    const rows = Array.from({ length: 200 }, () => [adversarial(254)]);
    const { ms, personal } = timed({ headers: ["h"], rows });
    expect(personal).toEqual([]);
    expect(ms).toBeLessThan(500);
  });

  it("masks the columns it can no longer afford to test (fail closed)", () => {
    const long = "x".repeat(254);
    const headers = Array.from({ length: 200 }, (_, i) => `note ${i}`);
    const rows = Array.from({ length: 200 }, () => headers.map(() => long));
    const t0 = Date.now();
    const personal = detectPersonalColumns({ headers, rows });
    expect(Date.now() - t0).toBeLessThan(2000);
    // 8 MiB / (200 values x 254 chars) = 165 columns tested; the rest are masked
    expect(personal[0]).toBe(Math.floor(DETECT_CHAR_BUDGET / (200 * 254)));
    expect(personal.length).toBe(200 - personal[0]);
  });
});

describe("email and phone length limits", () => {
  const email = (len: number) => {
    const domain = "@example.com";
    return "a".repeat(len - domain.length) + domain;
  };

  it("accepts a 254-character email and rejects a 255-character one", () => {
    expect(email(254)).toHaveLength(MAX_EMAIL_CHARS);
    expect(isEmail(email(254))).toBe(true);
    expect(isEmail(email(255))).toBe(false);
  });

  it("applies the email limit in column detection", () => {
    expect(detectPersonalColumns({ headers: ["h"], rows: [[email(254)], [email(254)]] })).toEqual([0]);
    expect(detectPersonalColumns({ headers: ["h"], rows: [[email(255)], [email(255)]] })).toEqual([]);
  });

  it("accepts a phone padded to 64 characters and rejects one padded to 65", () => {
    const phone = "+20 100 123 4567";
    expect(isPhone(phone.padStart(MAX_PHONE_CHARS))).toBe(true);
    expect(isPhone(phone.padStart(MAX_PHONE_CHARS + 1))).toBe(false);
    expect(isPhone(phone.padEnd(MAX_PHONE_CHARS))).toBe(true);
    expect(isPhone(phone.padEnd(MAX_PHONE_CHARS + 1))).toBe(false);
  });

  it("keeps the email shape rules", () => {
    for (const v of ["a@b.co", "a.b@c.d.e", "١@x.io", " a@b.co "]) expect(isEmail(v), v).toBe(true);
    for (const v of ["a@b", "@b.co", "a@.co", "a@b.", "a@@b.co", "a@b@c.co", "a b@c.co", "a@b .co"]) {
      expect(isEmail(v), v).toBe(false);
    }
  });
});

describe("phone, birth-date and identity headers (Excel-numeric values)", () => {
  // Excel stores 01012345678 as 1012345678 and international numbers as 201012345678: only the header can tell.
  const numeric = [["1012345678"], ["201123456789"]];
  const masked = (h: string, rows: string[][] = numeric) => detectPersonalColumns({ headers: [h], rows }).length === 1;

  it.each([
    "رقم التليفون", "التليفون", "تليفون", "تلفون", "رقم تليفون", "Cell", "Cell Phone", "Cell No", "Cell #", "Contact Number",
    "Contact No.", "Contact 2", "WhatsApp No.", "Tel.", "Phone No", "Mobile #",
  ])("masks %s", (h) => {
    expect(masked(h)).toBe(true);
  });

  it.each(["Date of Birth", "DOB", "D.O.B.", "Birth Date", "Birthday", "تاريخ الميلاد", "الميلاد"])("masks %s", (h) => {
    expect(masked(h, [["1990-05-01"], ["1985-02-11"]])).toBe(true);
  });

  it.each(["National ID", "National ID Number", "National Number", "ID Number", "SSN", "Passport No", "الرقم القومي", "الرقم القومى", "رقم قومي", "رقم الهوية", "الهوية"])(
    "masks %s",
    (h) => {
      expect(masked(h, [["29801011234567"], ["29001011234567"]])).toBe(true);
    },
  );

  it.each([
    "Number of Clicks", "Order Number", "Account No", "Invoice No", "Cell Phone Impressions", "Phone Calls", "Email Opens",
    "Mobile Users", "Campaign name", "Ad set name", "Campaign ID", "Ad ID", "National Sales", "Contact Type", "Cell Line",
    "Birthday Campaign", "Birth Rate", "Customer Phone Count", "الهوية البصرية", "عدد النقرات",
  ])("leaves %s visible", (h) => {
    expect(masked(h)).toBe(false);
  });
});

describe("preview scrub", () => {
  it("hides a cell that is itself an email or phone, even in a column that is not masked", () => {
    const table = {
      headers: ["Notes", "Spend", "Date", "Ref"],
      rows: [
        ["a@x.com", "1234567.89", "2026-10-01", "01012345678"],
        ["call me", "0.0123456789", "01/10/2026", "R-2"],
        ["vip", "12,345,678", "2026-10-02", "R-3"],
        ["ok", "-12345678", "2026-10-03", "1012345678"],
      ],
    };
    const personal = detectPersonalColumns(table);
    expect(personal).toEqual([]); // under half of each column looks personal
    const { preview, summary } = summariseTable(table, personal);
    expect(preview.slice(1)).toEqual([
      ["•••", "1234567.89", "2026-10-01", "•••"],
      ["call me", "0.0123456789", "01/10/2026", "R-2"],
      ["vip", "12,345,678", "2026-10-02", "R-3"],
      ["ok", "-12345678", "2026-10-03", "1012345678"],
    ]);
    expect(summary.columns.map((c) => c.masked)).toEqual([false, false, false, false]);
  });

  it("stays linear on long cells", () => {
    const long = "a".repeat(5_000_000) + "@x.com";
    const t0 = performance.now();
    const { preview } = summariseTable({ headers: ["Notes"], rows: [[long]] }, []);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(preview[1][0]).toBe(long); // over the email length limit: not an address
  });
});
