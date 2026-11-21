import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { firstSheetPath, parseDataFile } from "@/lib/files/parse-data";
import { makeXlsx } from "./fixtures/make-files";

const enc = (s: string) => new TextEncoder().encode(s);

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL_NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const colLetters = (n: number) => {
  let s = "";
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};
const inline = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
const sheetXml = (rows: string, before = "", after = "") =>
  `<worksheet ${NS}>${before}<sheetData>${rows}</sheetData>${after}</worksheet>`;
// A minimal XLSX zip built from raw XML, so layouts exceljs is slow to write can be tested.
async function rawXlsx(
  sheets: Record<string, string>,
  opts: { sheetTag?: string; rels?: string } = {},
): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "<Types/>");
  zip.file(
    "xl/workbook.xml",
    `<workbook ${NS} ${REL_NS}><sheets>${opts.sheetTag ?? '<sheet name="S" sheetId="1" r:id="rId1"/>'}</sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<Relationships>${opts.rels ?? '<Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/>'}</Relationships>`,
  );
  for (const [name, xml] of Object.entries(sheets)) zip.file(`xl/worksheets/${name}`, xml, { compression: "DEFLATE" });
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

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

  it("keeps only header-width cells of a very wide data row", async () => {
    const csv = "a\nx" + ",".repeat(3_000_000) + "y\nz";
    const t0 = Date.now();
    expect(await parseDataFile(enc(csv), "csv")).toEqual({ ok: true, table: { headers: ["a"], rows: [["x"], ["z"]] } });
    expect(Date.now() - t0).toBeLessThan(5000);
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

  it("rejects sparse data rows with a cell at the last column", async () => {
    const rows: (string | number)[][] = [["h"]];
    for (let i = 0; i < 5000; i++) {
      const r: (string | number)[] = [i];
      r[16383] = "x";
      rows.push(r);
    }
    const bytes = await makeXlsx(rows);
    const t0 = Date.now();
    const r = await parseDataFile(bytes, "xlsx");
    expect(r).toEqual({ ok: false, error: "too_many_columns" });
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

  describe("sparse data cells", () => {
    const sparseSheet = (col: string, rows: number) => {
      const parts = [`<row r="1">${inline("A1", "h")}</row>`];
      for (let i = 2; i <= rows + 1; i++) parts.push(`<row r="${i}">${inline(`A${i}`, "x")}${inline(`${col}${i}`, "y")}</row>`);
      return sheetXml(parts.join(""));
    };

    it.each([["ALL"], ["XFD"]])("rejects a data cell at column %s on 100k rows quickly", async (col) => {
      const bytes = await rawXlsx({ "sheet1.xml": sparseSheet(col, 100_000) });
      const t0 = Date.now();
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "too_many_columns" });
      expect(Date.now() - t0).toBeLessThan(5000);
    }, 60_000);

    it("still parses a legal 500-column sheet", async () => {
      const header = Array.from({ length: 500 }, (_, i) => `h${i}`);
      const r = await parseDataFile(await makeXlsx([header, header.map((_, i) => i)]), "xlsx");
      expect(r.ok && r.table.headers.length).toBe(500);
      expect(r.ok && r.table.rows[0][499]).toBe("499");
      expect(colLetters(500)).toBe("SF");
    });
  });

  describe("sheet XML vetting (tokenizer)", () => {
    const header = `<row r="1">${inline("A1", "h")}</row>`;
    const run = async (xml: string) => {
      const bytes = await rawXlsx({ "sheet1.xml": xml });
      const t0 = Date.now();
      const r = await parseDataFile(bytes, "xlsx");
      expect(Date.now() - t0).toBeLessThan(5000);
      return r;
    };
    const cellForms: Record<string, (col: string, i: number) => string> = {
      dollars: (col, i) => `<c r="$${col}$${i}" t="inlineStr"><is><t>y</t></is></c>`,
      leadingSpace: (col, i) => `<c r=" ${col}${i}" t="inlineStr"><is><t>y</t></is></c>`,
      entity: (col, i) => `<c r="&#${col.charCodeAt(0)};${col.slice(1)}${i}" t="inlineStr"><is><t>y</t></is></c>`,
      spaces: (col, i) => `<c${" ".repeat(200)}r="${col}${i}" t="inlineStr"><is><t>y</t></is></c>`,
      longAttr: (col, i) => `<c s="0" x="${"a".repeat(200)}" r="${col}${i}" t="inlineStr"><is><t>y</t></is></c>`,
    };
    const forms = Object.keys(cellForms);
    it.each(forms.flatMap((f) => [[f, "ALL"], [f, "XFD"]]))(
      "rejects the %s bypass at column %s on many rows",
      async (form, col) => {
        const rows = form === "spaces" || form === "longAttr" ? 20_000 : 100_000;
        const parts = [header];
        for (let i = 2; i <= rows + 1; i++) {
          parts.push(`<row r="${i}">${inline(`A${i}`, "x")}${cellForms[form](col, i)}</row>`);
        }
        const r = await run(sheetXml(parts.join("")));
        expect(r.ok).toBe(false);
      },
      60_000,
    );

    it("rejects 2M unterminated <c tags quickly", async () => {
      expect(await run(sheetXml("<row r='1'>" + "<c ".repeat(2_000_000)))).toEqual({ ok: false, error: "corrupt" });
    });

    it("rejects cells without a strict reference", async () => {
      expect(await run(sheetXml(`<row r="1"><c t="inlineStr"><is><t>y</t></is></c></row>`))).toEqual({
        ok: false,
        error: "corrupt",
      });
    });

    it.each([
      ["mergeCell", sheetXml(header, "", '<mergeCells count="1"><mergeCell ref="A1:SF100000"/></mergeCells>'), "corrupt"],
      ["col", sheetXml(header, '<cols><col min="1" max="100000000" width="9"/></cols>'), "too_many_columns"],
      [
        "dataValidation",
        sheetXml(header, "", '<dataValidations count="1"><dataValidation sqref="A1:XFD1048576" type="list"/></dataValidations>'),
        "too_many_columns",
      ],
    ])("rejects an expanding %s range", async (_n, xml, error) => {
      expect(await run(xml)).toEqual({ ok: false, error });
    });

    it("parses a legal sheet with a normal merged header range and single-quoted refs", async () => {
      const xml = sheetXml(
        `<row r='1'><c r='A1' t='inlineStr'><is><t>h</t></is></c></row><row r="2">${inline("A2", "v")}</row>`,
        '<cols><col min="1" max="3" width="9"/></cols>',
        '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>',
      );
      // exceljs copies a merge master's value into the merged cells.
      expect(await run(xml)).toMatchObject({ ok: true, table: { headers: ["h", "h", "h"], rows: [["v", "", ""]] } });
    });

    it("selects a later-numbered first sheet through a rewritten workbook and drops tables", async () => {
      const sheet2 = sheetXml(
        `<row r="1">${inline("A1", "RIGHT")}</row><row r="2">${inline("A2", "v")}</row>`,
        "",
        '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
      );
      const zip = await JSZip.loadAsync(
        await rawXlsx(
          { "sheet1.xml": sheetXml(`<row r="1">${inline("A1", "WRONG")}</row>`), "sheet2.xml": sheet2 },
          {
            sheetTag: '<sheet name="S" sheetId="1" r:id="rId9"/>',
            rels: '<Relationship Id="rId9" Type="x" Target="/xl/worksheets/sheet2.xml"/>',
          },
        ),
      );
      zip.file("xl/tables/table1.xml", '<table ref="A1:XFD1048576"/>');
      const bytes = await zip.generateAsync({ type: "uint8array" });
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: true, table: { headers: ["RIGHT"], rows: [["v"]] } });
    });

    it("is not slowed by a 300k-character attribute name on Relationship or sheet tags", async () => {
      const check = async (opts: { sheetTag?: string; rels?: string }) => {
        const zip = await JSZip.loadAsync(await rawXlsx({ "sheet1.xml": sheetXml(header) }, opts));
        const t0 = Date.now();
        const path = await firstSheetPath(zip);
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(path).toBe("xl/worksheets/sheet1.xml");
      };
      await check({ rels: `<Relationship ${"a".repeat(300_000)}/>` });
      await check({ sheetTag: `<sheet ${"a".repeat(300_000)}/>` });
    });
  });

  describe("firstSheetPath", () => {
    const pick = async (opts: { sheetTag?: string; rels?: string }) =>
      firstSheetPath(
        await JSZip.loadAsync(await rawXlsx({ "sheet1.xml": sheetXml(""), "sheet2.xml": sheetXml("") }, opts)),
      );
    const rel = (target: string, id = "rId9") => `<Relationship Id="${id}" Type="x" Target="${target}"/>`;
    const tag = (id: string) => `<sheet name="S" sheetId="1" r:id="${id}"/>`;

    it.each([
      "./worksheets/sheet2.xml",
      "worksheets/sheet2.xml",
      "/xl/worksheets/sheet2.xml",
      "../xl/worksheets/sheet2.xml",
    ])("resolves Target %s", async (target) => {
      expect(await pick({ sheetTag: tag("rId9"), rels: rel(target) })).toBe("xl/worksheets/sheet2.xml");
    });

    it("matches an r:id full of regex metacharacters by equality", async () => {
      const id = "(a+)+X.*";
      expect(await pick({ sheetTag: tag(id), rels: rel("worksheets/sheet2.xml", id) + rel("worksheets/sheet1.xml") })).toBe(
        "xl/worksheets/sheet2.xml",
      );
    });

    it("is immune to catastrophic-backtracking r:id values", async () => {
      const t0 = Date.now();
      const path = await pick({ sheetTag: tag("(a+)+X"), rels: rel("worksheets/sheet2.xml", "a".repeat(40)) });
      expect(path).toBe("xl/worksheets/sheet1.xml");
      expect(Date.now() - t0).toBeLessThan(500);
    });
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
