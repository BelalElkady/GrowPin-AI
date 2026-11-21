import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseDataFile } from "@/lib/files/parse-data";
import { makeXlsx } from "./fixtures/make-files";

const enc = (s: string) => new TextEncoder().encode(s);

describe("parseDataFile csv", () => {
  it("strips the BOM, detects semicolons and skips empty lines", async () => {
    expect(await parseDataFile(enc("﻿a;b\n1;2\n\n3;4"), "csv")).toEqual({
      ok: true,
      table: {
        headers: ["a", "b"],
        rows: [
          ["1", "2"],
          ["3", "4"],
        ],
      },
    });
  });

  it("maps empty input to no_text", async () => {
    expect(await parseDataFile(enc(""), "csv")).toEqual({ ok: false, error: "no_text" });
  });

  it("names blank headers, pads or trims ragged rows and keeps quoted newlines", async () => {
    const r = await parseDataFile(enc('a,,c\n"x\ny",2\n1,2,3,4'), "csv");
    expect(r).toEqual({
      ok: true,
      table: {
        headers: ["a", "column_2", "c"],
        rows: [
          ["x\ny", "2", ""],
          ["1", "2", "3"],
        ],
      },
    });
  });

  it("strips NUL characters from cells", async () => {
    const r = await parseDataFile(enc("a\nx\u0000y"), "csv");
    expect(r).toMatchObject({ ok: true, table: { rows: [["xy"]] } });
  });

  it("rejects more than 100000 data rows", async () => {
    const csv = "a\n" + Array.from({ length: 100_001 }, (_, i) => i).join("\n");
    expect(await parseDataFile(enc(csv), "csv")).toEqual({ ok: false, error: "too_many_rows" });
  });
});

describe("parseDataFile limits", () => {
  it("rejects a header wider than 500 columns quickly", async () => {
    const header = Array.from({ length: 3000 }, (_, i) => `h${i}`).join(",");
    const csv = header + "\n" + Array.from({ length: 1000 }, () => "1").join("\n");
    const t0 = Date.now();
    expect(await parseDataFile(enc(csv), "csv")).toEqual({ ok: false, error: "too_many_columns" });
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("rejects rows x columns above the cell cap as too_many_rows", async () => {
    const header = Array.from({ length: 500 }, (_, i) => `h${i}`).join(",");
    const csv = header + "\n" + Array.from({ length: 100_000 }, () => "1").join("\n");
    const t0 = Date.now();
    expect(await parseDataFile(enc(csv), "csv")).toEqual({ ok: false, error: "too_many_rows" });
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  it("counts only non-blank rows: comma-only and blank lines over the cap", async () => {
    const commas = "a\n" + Array.from({ length: 105_000 }, () => "1").join("\n,\n");
    expect(await parseDataFile(enc(commas), "csv")).toEqual({ ok: false, error: "too_many_rows" });
    const blanks = "a\n" + Array.from({ length: 105_000 }, () => "1").join("\n\n");
    expect(await parseDataFile(enc(blanks), "csv")).toEqual({ ok: false, error: "too_many_rows" });
  });

  it("keeps the exact row count just under the cap with blank lines", async () => {
    const csv = "a\n" + Array.from({ length: 99_000 }, () => "1").join("\n\n  \n");
    const r = await parseDataFile(enc(csv), "csv");
    expect(r.ok && r.table.rows.length).toBe(99_000);
  });
});

describe("parseDataFile xlsx", () => {
  it("reads the first sheet with ISO dates and string numbers", async () => {
    expect(await parseDataFile(await makeXlsx([["Day", "Clicks"], ["2026-10-01", 5]]), "xlsx")).toMatchObject({
      ok: true,
      table: { headers: ["Day", "Clicks"], rows: [["2026-10-01", "5"]] },
    });
  });

  it("renders dates, booleans, formulas and rich text as display strings", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("S");
    ws.addRow(["d", "b", "f", "r"]);
    ws.addRow([
      new Date(Date.UTC(2026, 9, 1)),
      true,
      { formula: "1+1", result: 2 },
      { richText: [{ text: "Hel" }, { text: "lo" }] },
    ]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    expect(await parseDataFile(bytes, "xlsx")).toMatchObject({
      ok: true,
      table: { rows: [["2026-10-01", "true", "2", "Hello"]] },
    });
  });

  it("maps garbage and empty input to corrupt", async () => {
    expect(await parseDataFile(new Uint8Array([0xff, 0x00, 0x13]), "xlsx")).toEqual({ ok: false, error: "corrupt" });
    expect(await parseDataFile(new Uint8Array(0), "xlsx")).toEqual({ ok: false, error: "corrupt" });
  });

  it("rejects more than 100000 data rows", async () => {
    const rows: (string | number)[][] = [["n"], ...Array.from({ length: 100_001 }, (_, i) => [i])];
    expect(await parseDataFile(await makeXlsx(rows), "xlsx")).toEqual({ ok: false, error: "too_many_rows" });
  }, 60_000);

  it("rejects a wide XLSX header before expanding", async () => {
    const header: (string | number)[] = ["h"];
    header[16383] = "x";
    expect(await parseDataFile(await makeXlsx([header, ["1"]]), "xlsx")).toEqual({
      ok: false,
      error: "too_many_columns",
    });
  });

  it("does not expand sparse rows to the highest used column", async () => {
    const rows: (string | number)[][] = [["h"]];
    for (let i = 0; i < 5000; i++) {
      const r: (string | number)[] = [i];
      r[16383] = "x";
      rows.push(r);
    }
    const bytes = await makeXlsx(rows);
    const t0 = Date.now();
    const r = await parseDataFile(bytes, "xlsx");
    expect(r.ok && r.table.rows[0]).toEqual(["0"]);
    expect(Date.now() - t0).toBeLessThan(15_000);
  }, 60_000);

  const padSheets = async (names: string[], pad: number, ks: number[]) => {
    const wb = new ExcelJS.Workbook();
    for (const n of names) wb.addWorksheet(n).addRows([["h"], [n]]);
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
    for (const k of ks) {
      const name = `xl/worksheets/sheet${k}.xml`;
      const xml = await zip.file(name)!.async("string");
      zip.file(name, xml.replace("</worksheet>", `${" ".repeat(pad)}</worksheet>`), { compression: "DEFLATE" });
    }
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  };

  it("materialises only the first worksheet of a multi-sheet workbook", async () => {
    const bytes = await padSheets(["A", "B", "C"], 10 * 1024 * 1024, [2, 3]);
    const t0 = Date.now();
    expect(await parseDataFile(bytes, "xlsx")).toMatchObject({ ok: true, table: { rows: [["A"]] } });
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  it("fails cleanly when several sheets are huge", async () => {
    const bytes = await padSheets(["A", "B", "C", "D"], 38 * 1024 * 1024, [1, 2, 3, 4]);
    const t0 = Date.now();
    expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "corrupt" });
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  describe("zip bombs", () => {
    const bomb = async () => {
      const zip = new JSZip();
      zip.file("xl/worksheets/sheet1.xml", new Uint8Array(50 * 1024 * 1024), { compression: "DEFLATE" });
      zip.file("[Content_Types].xml", "<Types/>");
      return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    };

    it("rejects a high-ratio XLSX before inflating", async () => {
      const bytes = await bomb();
      expect(bytes.length).toBeLessThan(200_000);
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "corrupt" });
    });

    it("aborts an XLSX whose declared size is forged", async () => {
      const bytes = await bomb();
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let patched = 0;
      for (let i = 0; i + 28 < bytes.length; i++) {
        if (view.getUint32(i, true) === 0x02014b50 && view.getUint32(i + 24, true) === 50 * 1024 * 1024) {
          view.setUint32(i + 24, 1000, true);
          patched++;
        }
      }
      expect(patched).toBe(1);
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "corrupt" });
    });
  });
});
