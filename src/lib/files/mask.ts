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

const INVISIBLE = /[\u200B-\u200D\uFEFF\u2060\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const ARABIC_MARKS = /[\u0640\u064B-\u065F\u0670]/g; // tatweel, harakat, dagger alef

// Folds visual variants so headers and values are compared in one canonical form: NFKC,
// no bidi/zero-width characters, no tatweel or diacritics, alef/yeh variants unified,
// and Arabic-Indic / Persian digits turned into ASCII digits.
export function foldText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(ARABIC_MARKS, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}

function normaliseHeader(h: string): string {
  return foldText(h).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const PERSONAL_HEADERS = new Set(
  [
    "name", "full name", "first name", "last name", "customer name", "contact name", "lead name", "client name",
    "customer", "contact",
    "email", "e-mail", "email address",
    "phone", "phone number", "phone 1", "phone 2", "mobile", "mobile number", "mobile no", "mobile no.",
    "telephone", "tel", "whatsapp", "whatsapp number",
    "cell", "cell phone", "cellphone", "contact number", "contact no",
    "date of birth", "birth date", "birthdate", "birthday", "dob", "d.o.b.",
    "national id", "national id number", "national number", "id number", "ssn", "social security number",
    "passport", "passport number",
    "address", "street", "street address",
    "الاسم", "اسم", "الاسم الكامل", "الاسم بالكامل", "اسم العميل", "الإسم", "إسم", "الأسم",
    "البريد الإلكتروني", "البريد", "الايميل", "ايميل",
    "الهاتف", "هاتف", "رقم الهاتف", "الجوال", "جوال", "رقم الجوال", "موبايل", "الموبايل", "رقم الموبايل",
    "تليفون", "التليفون", "رقم التليفون", "رقم تليفون", "تلفون", "التلفون", "رقم التلفون",
    "واتساب",
    "تاريخ الميلاد", "الميلاد", "تاريخ الولادة",
    "الرقم القومي", "رقم قومي", "رقم الهوية", "الهوية", "رقم البطاقة", "البطاقة الشخصية", "جواز السفر", "رقم جواز السفر",
    "العنوان", "عنوان",
  ].map(normaliseHeader),
);

const PERSONAL_TOKENS = new Set(
  [
    "email", "e-mail", "phone", "mobile", "telephone", "whatsapp",
    "ايميل", "بريد", "البريد", "جوال", "الجوال", "هاتف", "الهاتف", "موبايل", "الموبايل", "واتساب", "الواتساب",
    "تليفون", "التليفون", "تلفون", "التلفون",
    "address",
    // dates of birth and identity documents
    "birth", "birthday", "birthdate", "dob", "ssn", "passport", "الميلاد", "الولادة",
  ].map(normaliseHeader),
);
const NAME_TOKENS = new Set(["name", "اسم", "الاسم"].map(normaliseHeader));
const NAME_QUALIFIERS = new Set(
  [
    "full", "first", "last", "customer", "contact", "client", "lead", "person", "user",
    "الكامل", "بالكامل", "العميل", "الاول", "الاخير", "الثلاثي", "العائلة", "الشخص",
  ].map(normaliseHeader),
);

// Standard ad-metric words: a header containing one skips the token rule only (the exact list
// and the value rule still apply), so "Email Opens" or "Mobile Users" keep their totals.
const METRIC_TOKENS = new Set(
  [
    "clicks", "click", "opens", "open", "sends", "sent", "calls", "call", "impressions", "impression",
    "installs", "install", "users", "rate", "count", "conversions", "conversion", "views", "reach", "spend",
    "cost", "revenue", "campaign", "device", "ctr", "cpc", "cpm",
    "نقرات", "مكالمات", "ظهور", "مرات", "تثبيتات", "عدد", "معدل", "تكلفة", "ايرادات", "حملة", "جهاز",
  ].map(normaliseHeader),
);
// "tel" and "mail" are common word fragments ("Tel Aviv"), and "cell" and "contact" are ordinary
// words ("Cell Line", "Contact Type"), so they count only next to these ("Cell No", "Contact Number").
const WEAK_TOKENS = new Set(["tel", "mail", "cell", "contact"]);
const CONTACT_SUFFIX = new Set(["e", "number", "no", "nr", "work", "home", "office", "primary", "secondary", "personal"]);

// A national or identity number: "National ID", "National Number", "الرقم القومي", "رقم الهوية".
// Neither word alone is personal ("National Sales", "Campaign ID", "الهوية البصرية").
const NATIONAL = new Set(["national", "قومي", "القومي", "هوية", "الهوية"].map(normaliseHeader));
const NUMBER_WORDS = new Set(["id", "number", "no", "nr", "رقم", "الرقم"].map(normaliseHeader));
const isIdentityNumber = (tokens: string[]) =>
  tokens.some((t) => NATIONAL.has(t)) && tokens.some((t) => NUMBER_WORDS.has(t));

const tokensOf = (h: string) => normaliseHeader(h).split(" ").filter((t) => t !== "");

// "name" alone, or with person qualifiers only ("Full Name", "اسم العميل").
function isPersonName(tokens: string[]): boolean {
  return (
    tokens.some((t) => NAME_TOKENS.has(t)) && tokens.every((t) => NAME_TOKENS.has(t) || NAME_QUALIFIERS.has(t))
  );
}

function isPersonalHeader(rawHeader: string): boolean {
  const header = rawHeader.slice(0, 200); // names beyond this are irrelevant; keeps the scans below cheap
  const norm = normaliseHeader(header);
  if (PERSONAL_HEADERS.has(norm)) return true;
  // Text before the first bracket or separator is the real label; "Customer Name (Campaign)" is a name column.
  const label = header.split(/[([:|/]| [-–] /, 1)[0];
  if (isPersonName(tokensOf(label))) return true;
  // Bracketed text such as "(Arabic)" or "(Click to Call)" is a hint, not part of the meaning.
  const outside = normaliseHeader(header.replace(/\([^)]*\)|\[[^\]]*\]/g, " "));
  const tokens = (outside === "" ? norm : outside).split(" ").filter((t) => t !== "");
  if (tokens.some((t) => METRIC_TOKENS.has(t))) return false;
  const isDigits = (t: string) => /^\d+$/.test(t);
  if (isIdentityNumber(tokens)) return true;
  if (
    tokens.some(
      (t) =>
        PERSONAL_TOKENS.has(t) ||
        (WEAK_TOKENS.has(t) && tokens.every((o) => o === t || CONTACT_SUFFIX.has(o) || isDigits(o))),
    )
  ) {
    return true;
  }
  return isPersonName(tokens);
}

// RFC 5321 limits: an address has at most 254 characters, and a phone number is far shorter. Longer
// values are rejected on length before anything else runs.
export const MAX_EMAIL_CHARS = 254;
export const MAX_PHONE_CHARS = 64;
// Characters of sampled values that detectPersonalColumns may test in total. Past it, a column that
// still needs a value test is masked (fail closed) instead of tested.
export const DETECT_CHAR_BUDGET = 8 * 1024 * 1024;
// A masked column's cells are compared with its header only up to this length (a cell this long
// cannot fold to a header of at most MAX_EMAIL_CHARS characters short of extreme invisible padding).
const MAX_LEAK_CELL_CHARS = 4 * MAX_EMAIL_CHARS;

const PHONE = /^\+?[\d\s\-().]{8,20}$/;
// Dates such as 2026-10-01 also satisfy the phone shape, so they are excluded explicitly.
const DATE_LIKE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/;
// Ordinary metrics that happen to be long digit strings: decimals, negatives, accounting
// negatives and space-grouped thousands. Local (0...) and + numbers are never excluded.
const METRIC_LIKE = [/^[+-]?\d+\.\d+$/, /^-\d+$/, /^\(\d[\d,. ]*\)$/];
const SPACE_GROUPED = /^\d{1,3}( \d{3})+$/;

// The characters JavaScript's \s matches.
function isSpaceCode(c: number): boolean {
  return (
    (c >= 9 && c <= 13) || c === 32 || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff
  );
}

// The shape local@domain.tld (no whitespace, exactly one "@", a "." inside the domain with text on
// both sides), checked in one pass: the same language as /^[^\s@]+@[^\s@]+\.[^\s@]+$/ without its
// quadratic backtracking.
function hasEmailShape(s: string): boolean {
  const at = s.indexOf("@");
  if (at <= 0 || s.indexOf("@", at + 1) !== -1) return false;
  for (let i = 0; i < s.length; i++) if (isSpaceCode(s.charCodeAt(i))) return false;
  const dot = s.indexOf(".", at + 2);
  return dot !== -1 && dot < s.length - 1;
}

export function isEmail(v: string): boolean {
  if (v.length > MAX_EMAIL_CHARS) return false;
  return hasEmailShape(foldText(v).trim());
}

export function isPhone(raw: string): boolean {
  if (raw.length > MAX_PHONE_CHARS) return false;
  const v = foldText(raw).trim();
  if (!PHONE.test(v) || DATE_LIKE.test(v)) return false;
  if (METRIC_LIKE.some((re) => re.test(v))) return false;
  if (SPACE_GROUPED.test(v) && !v.startsWith("0")) return false;
  if (v.replace(/\D/g, "").length < 8) return false;
  return v.startsWith("+") || v.startsWith("0") || /[\s\-(]/.test(v);
}

export function detectPersonalColumns(table: Table): number[] {
  const personal: number[] = [];
  let budget = DETECT_CHAR_BUDGET;
  table.headers.forEach((header, c) => {
    if (isPersonalHeader(header)) {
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
    let hits = 0;
    for (const v of sample) {
      // Values over the email cap are rejected on length alone and cost nothing.
      if (v.length <= MAX_EMAIL_CHARS) budget -= v.length;
      if (budget < 0) {
        personal.push(c);
        return;
      }
      if (isEmail(v) || isPhone(v)) hits++;
    }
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
    if (isEmail(v) || isPhone(v)) return `column_${c + 1}`;
    if (!masked.has(c)) return h;
    // Folded once; a header longer than an email is not a person's contact detail or name.
    const folded = foldText(v);
    if (folded.length > MAX_EMAIL_CHARS) return h;
    const leaks = table.rows.some((r) => {
      const x = cell(r, c);
      return x.length <= MAX_LEAK_CELL_CHARS && foldText(x).trim() === folded;
    });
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
      // A cell that is itself an email or phone number is hidden even in a column that is not masked
      // (the value rules are linear, length-capped and leave dates and ordinary numbers alone).
      .map((r) => headers.map((_, c) => {
        const v = cell(r, c);
        return masked.has(c) || isEmail(v) || isPhone(v) ? MASK : v;
      })),
  ];
  return { summary: { rowCount: table.rows.length, columns }, preview };
}
