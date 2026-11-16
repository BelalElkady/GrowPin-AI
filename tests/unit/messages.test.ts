import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

function flat(obj: Record<string, unknown>, prefix = ""): [string, string][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null
      ? flat(v as Record<string, unknown>, `${prefix}${k}.`)
      : ([[`${prefix}${k}`, String(v)]] as [string, string][]),
  );
}
const flatKeys = (o: Record<string, unknown>) => flat(o).map(([k]) => k);
const flatValues = (o: Record<string, unknown>) => flat(o).map(([, v]) => v);

describe("messages", () => {
  it("ar and en have identical key sets", () =>
    expect(flatKeys(ar).sort()).toEqual(flatKeys(en).sort()));
  it("no empty strings", () =>
    expect(flatValues(en).concat(flatValues(ar)).filter((v) => !v.trim())).toEqual([]));
  it("has every namespace and error code", () => {
    for (const ns of ["common","auth","nav","home","agency","team","clients","settings","invite","errors","soon"])
      expect(Object.keys(en)).toContain(ns);
    for (const c of ["not_authenticated","not_allowed","invalid_input","not_found","already_member","invitation_invalid","invitation_email_mismatch","email_unconfirmed","last_owner","unknown"])
      expect(Object.keys(en.errors)).toContain(c);
  });
});
