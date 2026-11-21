export type Table = { headers: string[]; rows: string[][] };

export type DataSummary = {
  rowCount: number;
  columns: {
    name: string;
    type: "number" | "date" | "text";
    masked: boolean;
    distinct?: number;
    total?: number;
    min?: string;
    max?: string;
  }[];
};

const PREVIEW_ROWS = 20;
const SAMPLE_VALUES = 200;
const MASK = "•••";

function normaliseHeader(h: string): string {
  return h.toLowerCase().trim().replace(/[\s_-]+/g, " ");
}

const PERSONAL_HEADERS = new Set(
  [
    "name", "full name", "first name", "last name", "customer name", "contact name", "lead name", "client name",
    "email", "e-mail", "email address",
    "phone", "phone number", "mobile", "mobile number", "telephone", "tel", "whatsapp",
    "address", "street", "street address",
    "الاسم", "اسم", "الاسم الكامل", "اسم العميل",
    "البريد الإلكتروني", "البريد", "الايميل", "ايميل",
    "الهاتف", "هاتف", "رقم الهاتف", "الجوال", "جوال", "موبايل", "رقم الموبايل", "واتساب",
    "العنوان", "عنوان",
  ].map(normaliseHeader),
);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s\-().]{8,20}$/;
// Dates such as 2026-10-01 also satisfy the phone shape, so they are excluded explicitly.
const DATE_LIKE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/;

function isEmail(v: string): boolean {
  return EMAIL.test(v);
}

function isPhone(v: string): boolean {
  if (!PHONE.test(v) || DATE_LIKE.test(v)) return false;
  if (v.replace(/\D/g, "").length < 8) return false;
  return v.startsWith("+") || v.startsWith("0") || /[\s\-(]/.test(v);
}

export function detectPersonalColumns(table: Table): number[] {
  const personal: number[] = [];
  table.headers.forEach((header, c) => {
    if (PERSONAL_HEADERS.has(normaliseHeader(header))) {
      personal.push(c);
      return;
    }
    const sample: string[] = [];
    for (const row of table.rows) {
      const v = (row[c] ?? "").trim();
      if (v !== "") sample.push(v);
      if (sample.length >= SAMPLE_VALUES) break;
    }
    if (sample.length === 0) return;
    const hits = sample.filter((v) => isEmail(v) || isPhone(v)).length;
    if (hits * 2 >= sample.length) personal.push(c);
  });
  return personal;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

function toNumber(v: string): number | null {
  const stripped = v.replace(/,/g, "");
  return NUMBER.test(stripped) ? Number(stripped) : null;
}

function toIsoDate(v: string): string | null {
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export function summariseTable(
  table: Table,
  personal: number[],
): { summary: DataSummary; preview: string[][] } {
  const masked = new Set(personal);
  const cell = (r: string[], c: number) => r[c] ?? "";

  // A header can itself be personal data (an email, a phone, or a name that repeats in the
  // column below), so such headers are replaced before they reach the summary or preview.
  const headers = table.headers.map((h, c) => {
    const v = h.trim();
    const leaks =
      isEmail(v) || isPhone(v) || (masked.has(c) && table.rows.some((r) => cell(r, c).trim() === v));
    return leaks ? `column_${c + 1}` : h;
  });

  const columns = headers.map((name, c): DataSummary["columns"][number] => {
    const values = table.rows.map((r) => cell(r, c).trim()).filter((v) => v !== "");
    const distinct = new Set(values).size;
    if (masked.has(c)) return { name, type: "text", masked: true, distinct };
    if (values.length > 0) {
      const nums = values.map(toNumber);
      if (nums.every((n): n is number => n !== null)) {
        return { name, type: "number", masked: false, total: Number(nums.reduce((a, b) => a + b, 0).toFixed(6)) };
      }
      const dates = values.map(toIsoDate);
      if (dates.every((d): d is string => d !== null)) {
        const sorted = [...dates].sort();
        return { name, type: "date", masked: false, min: sorted[0], max: sorted[sorted.length - 1] };
      }
    }
    return { name, type: "text", masked: false, distinct };
  });

  const preview = [
    headers,
    ...table.rows
      .slice(0, PREVIEW_ROWS)
      .map((r) => headers.map((_, c) => (masked.has(c) ? MASK : cell(r, c)))),
  ];
  return { summary: { rowCount: table.rows.length, columns }, preview };
}
