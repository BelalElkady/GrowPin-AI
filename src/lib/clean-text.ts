// Text that is going to be stored in Postgres: NUL cannot be held by a text column, and a lone
// surrogate does not survive JSON. The cut never splits a surrogate pair.
export function cleanText(s: string, max: number): string {
  let t = s.includes("\u0000") ? s.replace(/\u0000/g, "") : s;
  if (t.length > max) {
    const last = t.charCodeAt(max - 1);
    t = t.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
  }
  return t.toWellFormed();
}
