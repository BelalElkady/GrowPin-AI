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
