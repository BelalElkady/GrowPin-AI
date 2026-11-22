import ExcelJS from "exceljs";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { firstSheetPath, parseDataFile } from "@/lib/files/parse-data";
import { detectPersonalColumns, summariseTable } from "@/lib/files/mask";
import { isDateFormat, serialToIsoDate } from "@/lib/files/xlsx-reader";
import { makeXlsx } from "./fixtures/make-files";
import { MAX_XLSX_ENTRY_BYTES } from "@/lib/files/zip-guard";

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
// A minimal XLSX zip built from raw XML, so hostile or unusual layouts can be tested.
async function rawXlsx(
  sheets: Record<string, string>,
  opts: { sheetTag?: string; rels?: string; parts?: Record<string, string>; workbookPr?: string } = {},
): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "<Types/>");
  zip.file(
    "xl/workbook.xml",
    `<workbook ${NS} ${REL_NS}>${opts.workbookPr ?? ""}<sheets>${opts.sheetTag ?? '<sheet name="S" sheetId="1" r:id="rId1"/>'}</sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<Relationships>${opts.rels ?? '<Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/>'}</Relationships>`,
  );
  for (const [name, xml] of Object.entries(sheets)) zip.file(`xl/worksheets/${name}`, xml, { compression: "DEFLATE" });
  for (const [name, xml] of Object.entries(opts.parts ?? {})) zip.file(name, xml, { compression: "DEFLATE" });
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

  it("ignores data cells beyond the header width", async () => {
    const rows: (string | number)[][] = [["h"]];
    for (let i = 0; i < 1000; i++) {
      const r: (string | number)[] = [i];
      r[16383] = "x";
      rows.push(r);
    }
    const r = await parseDataFile(await makeXlsx(rows), "xlsx");
    expect(r.ok && r.table.rows.length).toBe(1000);
    expect(r.ok && r.table.rows.every((row) => row.length === 1)).toBe(true);
    expect(r.ok && r.table.rows[999]).toEqual(["999"]);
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
    expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "too_many_rows" }); // the first sheet is over the size cap
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  // Parses a one-sheet raw-XML workbook quickly; an ok table never has a row wider than its header.
  const run = async (xml: string, parts: Record<string, string> = {}, limitMs = 5000) => {
    const bytes = await rawXlsx({ "sheet1.xml": xml }, { parts });
    const t0 = Date.now();
    const r = await parseDataFile(bytes, "xlsx");
    expect(Date.now() - t0).toBeLessThan(limitMs);
    if (r.ok) expect(r.table.rows.every((row) => row.length === r.table.headers.length)).toBe(true);
    return r;
  };
  const header = `<row r="1">${inline("A1", "h")}</row>`;

  describe("sparse data cells", () => {
    const sparseSheet = (col: string, rows: number) => {
      const parts = [header];
      for (let i = 2; i <= rows + 1; i++) parts.push(`<row r="${i}">${inline(`A${i}`, "x")}${inline(`${col}${i}`, "y")}</row>`);
      return sheetXml(parts.join(""));
    };

    it.each([["ALL"], ["XFD"]])("ignores a data cell at column %s on 100k rows quickly", async (col) => {
      const r = await run(sparseSheet(col, 100_000));
      expect(r.ok && r.table.rows.length).toBe(100_000);
      expect(r.ok && r.table.rows[0]).toEqual(["x"]);
    }, 60_000);

    it("still parses a legal 500-column sheet", async () => {
      const head = Array.from({ length: 500 }, (_, i) => `h${i}`);
      const r = await parseDataFile(await makeXlsx([head, head.map((_, i) => i)]), "xlsx");
      expect(r.ok && r.table.headers.length).toBe(500);
      expect(r.ok && r.table.rows[0][499]).toBe("499");
      expect(colLetters(500)).toBe("SF");
    });

    it("stops 100,001 rows with cells at A and SF plus a large merge at the cell cap", async () => {
      const parts: string[] = [];
      for (let r = 1; r <= 100_001; r++) parts.push(`<row r="${r}"><c r="A${r}"><v>1</v></c><c r="SF${r}"><v>1</v></c></row>`);
      const xml = sheetXml(parts.join(""), "", '<mergeCells count="1"><mergeCell ref="B2:SE4017"/></mergeCells>');
      // header width 500 x 4,000 rows reaches MAX_CELLS
      expect(await run(xml)).toEqual({ ok: false, error: "too_many_rows" });
    }, 60_000);
  });

  describe("cell references", () => {
    const cellForms: Record<string, [(col: string, i: number) => string, "ok" | "corrupt"]> = {
      dollars: [(col, i) => `<c r="$${col}$${i}" t="inlineStr"><is><t>y</t></is></c>`, "corrupt"],
      leadingSpace: [(col, i) => `<c r=" ${col}${i}" t="inlineStr"><is><t>y</t></is></c>`, "corrupt"],
      entity: [(col, i) => `<c r="&#${col.charCodeAt(0)};${col.slice(1)}${i}" t="inlineStr"><is><t>y</t></is></c>`, "ok"],
      spaces: [(col, i) => `<c${" ".repeat(200)}r="${col}${i}" t="inlineStr"><is><t>y</t></is></c>`, "ok"],
      longAttr: [(col, i) => `<c s="0" x="${"a".repeat(200)}" r="${col}${i}" t="inlineStr"><is><t>y</t></is></c>`, "ok"],
    };
    it.each(Object.keys(cellForms).flatMap((f) => [[f, "ALL"], [f, "XFD"]]))(
      "never widens the table through the %s form at column %s",
      async (form, col) => {
        const [make, expected] = cellForms[form];
        const rows = form === "spaces" || form === "longAttr" ? 20_000 : 100_000; // stays under the 25 MB entry cap
        const parts = [header];
        for (let i = 2; i <= rows + 1; i++) parts.push(`<row r="${i}">${inline(`A${i}`, "x")}${make(col, i)}</row>`);
        const r = await run(sheetXml(parts.join("")));
        if (expected === "corrupt") expect(r).toEqual({ ok: false, error: "corrupt" });
        else expect(r.ok && r.table.rows.length).toBe(rows);
      },
      60_000,
    );

    it("reads cells without a reference in sequence after the previous cell", async () => {
      const xml = sheetXml(
        `<row><c t="inlineStr"><is><t>a</t></is></c><c r="C1" t="inlineStr"><is><t>c</t></is></c><c t="inlineStr"><is><t>d</t></is></c></row>` +
          `<row><c><v>1</v></c><c><v>2</v></c><c><v>3</v></c><c><v>4</v></c><c><v>5</v></c></row>`,
      );
      expect(await run(xml)).toEqual({
        ok: true,
        table: { headers: ["a", "column_2", "c", "d"], rows: [["1", "2", "3", "4"]] },
      });
    });

    it.each(["a1", "A0", "A01", "AAAA1", "XFE1", "A1048577", "A1 ", "1A", "A", "A1:B2"])(
      "rejects the malformed reference %s",
      async (ref) => {
        expect(await run(sheetXml(`<row><c r="${ref}"><v>1</v></c></row>`))).toEqual({ ok: false, error: "corrupt" });
      },
    );

    it("rejects 2M unterminated <c tags quickly", async () => {
      expect(await run(sheetXml("<row r='1'>" + "<c ".repeat(2_000_000)))).toEqual({ ok: false, error: "corrupt" });
    });

    it("ignores a blank header cell beyond 500 columns and rejects a non-blank one", async () => {
      expect(await run(sheetXml(`<row>${inline("A1", "h")}<c r="XFD1" s="1"/></row>`))).toEqual({
        ok: true,
        table: { headers: ["h"], rows: [] },
      });
      expect(await run(sheetXml(`<row>${inline("A1", "h")}${inline("SG1", "x")}</row>`))).toEqual({
        ok: false,
        error: "too_many_columns",
      });
    });
  });

  describe("sheet features outside the cell grid are ignored", () => {
    const data = header + `<row r="2">${inline("A2", "v")}</row>`;
    it.each([
      ["a huge mergeCell", sheetXml(data, "", '<mergeCells count="1"><mergeCell ref="A1:SF100000"/></mergeCells>')],
      ["a huge col range", sheetXml(data, '<cols><col min="1" max="100000000" width="9"/></cols>')],
      [
        "a whole-sheet dataValidation",
        sheetXml(data, "", '<dataValidations count="1"><dataValidation sqref="A1:XFD1048576" type="list"/></dataValidations>'),
      ],
      [
        "a whole-sheet selection",
        sheetXml(
          data,
          '<sheetViews><sheetView workbookViewId="0"><selection activeCell="A1" sqref="A1:XFD1048576"/></sheetView></sheetViews>',
        ),
      ],
      ["full-width column styles", sheetXml(data, '<cols><col min="1" max="16384" width="12" customWidth="1"/></cols>')],
      [
        "LibreOffice column styles",
        sheetXml(
          data,
          '<cols><col collapsed="false" customWidth="false" hidden="false" outlineLevel="0" max="1025" min="1" style="0" width="11.52"/></cols>',
        ),
      ],
      [
        "200 conditional-formatting ranges",
        sheetXml(
          data,
          "",
          `<conditionalFormatting sqref="${Array.from({ length: 200 }, (_, i) => `K${2 * i + 2}:L${2 * i + 2}`).join(" ")}"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1</formula></cfRule></conditionalFormatting>`,
        ),
      ],
      ["a merged header", sheetXml(data, "", '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>')],
      [
        "40,000 merges",
        sheetXml(
          data,
          "",
          `<mergeCells count="40000">${Array.from({ length: 40_000 }, (_, i) => `<mergeCell ref="B${i + 1}:C${i + 1}"/>`).join("")}</mergeCells>`,
        ),
      ],
      [
        "hyperlinks, tables and an extension list",
        sheetXml(
          data,
          "",
          '<hyperlinks><hyperlink ref="A2" r:id="rId1"/></hyperlinks><tableParts count="1"><tablePart r:id="rId2"/></tableParts><extLst><ext uri="{x}"><x14:dataValidations xmlns:x14="x"><x14:dataValidation><xm:sqref xmlns:xm="m">A1:XFD1048576</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>',
        ),
      ],
    ])("parses a sheet with %s", async (_n, xml) => {
      expect(await run(xml)).toEqual({ ok: true, table: { headers: ["h"], rows: [["v"]] } });
    });
  });

  describe("XML structure", () => {
    it.each([
      ["4M unclosed elements after the data", sheetXml(header).replace("</worksheet>", "<a>".repeat(4_000_000))],
      ["deep nesting", sheetXml(header, "", "<a>".repeat(500_000) + "</a>".repeat(500_000))],
      ["65 nested elements", sheetXml(header, "", "<a>".repeat(64) + "</a>".repeat(64))],
      ["a DOCTYPE", '<!DOCTYPE x [<!ENTITY e "y">]>' + sheetXml(header)],
      ["an unknown entity", sheetXml(`<row>${inline("A1", "&e;")}</row>`)],
      ["an unterminated comment", sheetXml(header) + "<!--" + "a".repeat(100)],
      ["a mismatched end tag", sheetXml(`<row>${inline("A1", "h")}</rows>`)],
      ["an unterminated quote", sheetXml(`<row><c r="A1`)],
    ])("rejects %s quickly", async (_n, xml) => {
      expect(await run(xml)).toEqual({ ok: false, error: "corrupt" });
    }, 30_000);

    it("accepts 64 nested elements", async () => {
      expect(await run(sheetXml(header, "", "<a>".repeat(63) + "</a>".repeat(63)))).toMatchObject({ ok: true });
    });
  });

  describe("values", () => {
    const styles = (numFmts: string, xfs: number[]) =>
      `<styleSheet ${NS}><numFmts count="1">${numFmts}</numFmts><fonts count="1"><font/></fonts><cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.map((id) => `<xf numFmtId="${id}" fontId="0"/>`).join("")}</cellXfs><dxfs count="1"><dxf><numFmt numFmtId="14" formatCode="General"/></dxf></dxfs></styleSheet>`;
    const fmts =
      '<numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="0&quot; yds&quot;"/><numFmt numFmtId="167" formatCode="[h]:mm:ss"/><numFmt numFmtId="168" formatCode="#,##0.00\\ [$SAR]"/>';
    const xfs = [0, 14, 164, 165, 166, 167, 168, 22];
    const num = (ref: string, v: string, s: number) => `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    const withStyles = { "xl/styles.xml": styles(fmts, xfs) };

    it("converts date-formatted numbers to ISO dates and leaves other formats as numbers", async () => {
      const head = `<row>${["a", "b", "c", "d", "e", "f", "g", "h"].map((h, i) => inline(`${colLetters(i + 1)}1`, h)).join("")}</row>`;
      const row = `<row>${num("A2", "46296", 0)}${num("B2", "46296", 1)}${num("C2", "46296", 2)}${num("D2", "46296.75", 3)}${num("E2", "46296", 4)}${num("F2", "0.5", 5)}${num("G2", "1200.5", 6)}${num("H2", "46296.5", 7)}</row>`;
      expect(await run(sheetXml(head + row), withStyles)).toMatchObject({
        ok: true,
        table: { rows: [["46296", "2026-10-01", "2026-10-01", "2026-10-01", "46296", "1899-12-30", "1200.5", "2026-10-01"]] },
      });
    });

    it("honours the 1904 date system and the 1900 leap-year bug", async () => {
      const head = `<row>${inline("A1", "d")}</row>`;
      const rows = ["1", "59", "60", "61", "46296"].map((v, i) => `<row>${num(`A${i + 2}`, v, 1)}</row>`).join("");
      const r1900 = await run(sheetXml(head + rows), withStyles);
      expect(r1900.ok && r1900.table.rows.map((r) => r[0])).toEqual([
        "1900-01-01",
        "1900-02-28",
        "1900-02-29",
        "1900-03-01",
        "2026-10-01",
      ]);
      const bytes = await rawXlsx(
        { "sheet1.xml": sheetXml(head + `<row>${num("A2", "44834", 1)}</row>`) },
        { parts: withStyles, workbookPr: '<workbookPr date1904="1"/>' },
      );
      expect(await parseDataFile(bytes, "xlsx")).toMatchObject({ ok: true, table: { rows: [["2026-10-01"]] } });
    });

    it("reads shared, rich, inline, formula, boolean and error cells", async () => {
      const sst = `<sst ${NS}><si><t>plain &amp; simple</t></si><si><r><rPr><b/></rPr><t>Hel</t></r><r><t xml:space="preserve">lo </t></r><rPh sb="0" eb="1"><t>PHONETIC</t></rPh></si><si><t><![CDATA[<raw>]]></t></si></sst>`;
      const row =
        `<row><c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>1</v></c><c r="C2" t="s"><v>2</v></c>` +
        `<c r="D2" t="inlineStr"><is><r><t>in</t></r><r><t>line &#x263A;</t></r></is></c>` +
        `<c r="E2" t="str"><f>A2&amp;"x"</f><v>abc</v></c><c r="F2"><f>1+1</f><v>2</v></c><c r="G2"><f>1+1</f></c>` +
        `<c r="H2" t="b"><v>1</v></c><c r="I2" t="b"><v>0</v></c><c r="J2" t="e"><v>#N/A</v></c>` +
        `<c r="K2"><v>1.50</v></c><c r="L2"><v>1E3</v></c><c r="M2"><v></v></c><c r="N2" t="d"><v>2026-10-01T00:00:00</v></c></row>`;
      const head = `<row>${Array.from({ length: 14 }, (_, i) => inline(`${colLetters(i + 1)}1`, `h${i}`)).join("")}</row>`;
      expect(await run(sheetXml(head + row), { "xl/sharedStrings.xml": sst })).toMatchObject({
        ok: true,
        table: {
          rows: [
            ["plain & simple", "Hello ", "<raw>", "inline ☺", "abc", "2", "", "true", "false", "", "1.5", "1000", "", "2026-10-01"],
          ],
        },
      });
    });

    it("rejects a shared-string index past the table", async () => {
      const xml = sheetXml(`<row><c r="A1" t="s"><v>1</v></c></row>`);
      expect(await run(xml, { "xl/sharedStrings.xml": `<sst ${NS}><si><t>a</t></si></sst>` })).toEqual({
        ok: false,
        error: "corrupt",
      });
      expect(await run(xml)).toEqual({ ok: false, error: "corrupt" });
    });

    it("decides custom date formats with a linear scan", () => {
      const dates = ["yyyy-mm-dd", "dd/mm/yyyy", "YYYY-MM-DD", "[$-409]mmmm d, yyyy;@", "h:mm AM/PM", "[h]:mm:ss", 'm/d/yy "h":mm'];
      for (const code of dates) expect(isDateFormat(code), code).toBe(true);
      const numbers = ["General", "0.00", "#,##0", '0" days"', "0.0\\m", "#,##0_);[Red](#,##0)", "[Red][>=100]0", "@", "0.00E+00"];
      for (const code of [...numbers, "y".repeat(300)]) expect(isDateFormat(code), code).toBe(false);
    });
  });

  describe("hostile styles and shared strings", () => {
    const st = (code: string) =>
      `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="${code}"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`;
    const rowsUsingStyle = (n: number, rowStyle: boolean) =>
      sheetXml(
        header +
          Array.from({ length: n }, (_, i) =>
            rowStyle
              ? `<row r="${i + 2}" s="1" customFormat="1">${inline(`A${i + 2}`, "x")}</row>`
              : `<row><c r="A${i + 2}" s="1"><v>${i}</v></c></row>`,
          ).join(""),
      );

    it("rejects a 10 MB number format quickly", async () => {
      const r = await run(rowsUsingStyle(200, true), { "xl/styles.xml": st("0".repeat(10 * 1024 * 1024)) });
      expect(r).toEqual({ ok: false, error: "corrupt" });
    }, 30_000);

    it("treats an over-long format code as a number format", async () => {
      const r = await run(rowsUsingStyle(20_000, false), { "xl/styles.xml": st("[".repeat(300_000)) });
      expect(r.ok && r.table.rows.length).toBe(20_000);
      expect(r.ok && r.table.rows[5]).toEqual(["5"]);
    }, 30_000);

    it("joins a rich string with 700k runs once and caps it", async () => {
      const sst = `<sst ${NS}><si>${"<r><rPr><b/></rPr><t>a</t></r>".repeat(700_000)}</si></sst>`;
      const rows = Array.from({ length: 2000 }, (_, i) => `<row><c r="A${i + 2}" t="s"><v>0</v></c></row>`).join("");
      const r = await run(sheetXml(header + rows), { "xl/sharedStrings.xml": sst });
      expect(r.ok && r.table.rows.length).toBe(2000);
      expect(r.ok && r.table.rows[0][0].length).toBe(32_767);
    }, 30_000);

    it("reads 1.5M tiny shared strings", async () => {
      const sst = `<sst ${NS}>${"<si><t>a</t></si>".repeat(1_500_000)}</sst>`;
      const xml = sheetXml(header + `<row><c r="A2" t="s"><v>1499999</v></c></row>`);
      expect(await run(xml, { "xl/sharedStrings.xml": sst })).toEqual({ ok: true, table: { headers: ["h"], rows: [["a"]] } });
    }, 30_000);

    it("decides a long blank shared string once, not per referencing cell", async () => {
      const sst = `<sst ${NS}><si><t xml:space="preserve">${" ".repeat(32_767)}</t></si><si><t>h</t></si></sst>`;
      const blanks = `<row>${'<c t="s"><v>0</v></c>'.repeat(100)}</row>`.repeat(1000);
      const xml = sheetXml(`${blanks}<row><c t="s"><v>1</v></c></row>${blanks}<row><c t="s"><v>1</v></c></row>`);
      // 200,000 references to a 32,767-space string, before and after the header
      expect(await run(xml, { "xl/sharedStrings.xml": sst }, 3000)).toEqual({ ok: true, table: { headers: ["h"], rows: [["h"]] } });
    });

    it("caps the total text a table may repeat from one shared string", async () => {
      const sst = `<sst ${NS}><si><t>${"x".repeat(32_767)}</t></si></sst>`;
      const rows = Array.from({ length: 4000 }, (_, i) => `<row><c r="A${i + 2}" t="s"><v>0</v></c></row>`).join("");
      expect(await run(sheetXml(header + rows), { "xl/sharedStrings.xml": sst })).toEqual({
        ok: false,
        error: "too_many_rows",
      });
    });
  });

  describe("text edge cases", () => {
    const pair = "\u{1F600}"; // a surrogate pair
    const straddle = "x".repeat(32_766) + pair + "tail"; // the pair straddles the 32,767-character cut
    const cutTo = "x".repeat(32_766);
    const sharedCell = (sst: string) => run(sheetXml(header + `<row><c r="A2" t="s"><v>0</v></c></row>`), { "xl/sharedStrings.xml": sst });
    const value = (r: Awaited<ReturnType<typeof run>>) => (r.ok ? r.table.rows[0][0] : r);
    const noLoneSurrogate = (s: unknown) => typeof s === "string" && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s);

    it("never leaves a lone high surrogate at the cell cut", async () => {
      const results = [
        await sharedCell(`<sst ${NS}><si><t>${straddle}</t></si></sst>`),
        await sharedCell(`<sst ${NS}><si><r><t>${"x".repeat(32_766)}</t></r><r><t>${pair}tail</t></r></si></sst>`),
        await sharedCell(`<sst ${NS}><si><t><![CDATA[${straddle}]]></t></si></sst>`),
        await run(sheetXml(header + `<row>${inline("A2", straddle)}</row>`)),
        await run(sheetXml(header + `<row><c r="A2" t="str"><f>x</f><v>${straddle}</v></c></row>`)),
      ];
      for (const r of results) {
        expect(value(r)).toBe(cutTo);
        expect(noLoneSurrogate(value(r))).toBe(true);
      }
    });

    it("keeps a whole surrogate pair that ends exactly at the cut", async () => {
      const exact = "x".repeat(32_765) + pair;
      expect(value(await run(sheetXml(header + `<row>${inline("A2", exact + "y")}</row>`)))).toBe(exact);
    });

    it("normalises raw CR LF and lone CR in text to LF but keeps &#13;", async () => {
      const sst = `<sst ${NS}><si><t>s1\r\ns2</t></si><si><t><![CDATA[c1\r\nc2\rc3]]></t></si></sst>`;
      const row =
        `<row><c r="A2" t="inlineStr"><is><t>a\r\nb</t></is></c><c r="B2" t="inlineStr"><is><t>a\rb</t></is></c>` +
        `<c r="C2" t="inlineStr"><is><t>a&#13;\nb</t></is></c><c r="D2" t="str"><v>x\r\ny</v></c>` +
        `<c r="E2" t="s"><v>0</v></c><c r="F2" t="s"><v>1</v></c></row>`;
      const head = `<row>${["a", "b", "c", "d", "e", "f"].map((h, i) => inline(`${colLetters(i + 1)}1`, h)).join("")}</row>`;
      expect(await run(sheetXml(head + row), { "xl/sharedStrings.xml": sst })).toEqual({
        ok: true,
        table: { headers: ["a", "b", "c", "d", "e", "f"], rows: [["a\nb", "a\nb", "a\r\nb", "x\ny", "s1\ns2", "c1\nc2\nc3"]] },
      });
    });

    it("bounds date serials in both date systems", () => {
      expect(serialToIsoDate(2_958_465, false)).toBe("9999-12-31");
      expect(serialToIsoDate(2_958_466, false)).toBe("2958466");
      expect(serialToIsoDate(2_958_465.99999999, false)).not.toMatch(/^\+|^1\d{4}-/); // no "+010000-01"
      expect(serialToIsoDate(2_957_003, true)).toBe("9999-12-31");
      expect(serialToIsoDate(2_957_004, true)).toBe("2957004");
      expect(serialToIsoDate(2_958_465, true)).toBe("2958465");
      expect(serialToIsoDate(0, true)).toBe("1904-01-01");
      expect(serialToIsoDate(-1, true)).toBe("-1");
    });
  });

  describe("personal-data checks on hostile XLSX values", () => {
    // "a@a.a. ... a.@" cut to 32,767 characters, referenced by 2,805 cells
    const s = ("a@" + "a.".repeat(20_000) + "@").slice(0, 32_765) + "@";
    it.each([["h"], ["Email"]])("detects and summarises 2,805 x 32K email-like cells quickly (header %s)", async (h) => {
      const rows = `<row>${inline("A1", h)}</row>` + Array.from({ length: 2805 }, () => `<row><c t="s"><v>0</v></c></row>`).join("");
      const r = await run(sheetXml(rows), { "xl/sharedStrings.xml": `<sst ${NS}><si><t>${s}</t></si></sst>` });
      expect(r.ok && r.table.rows.length).toBe(2805);
      if (!r.ok) return;
      const t0 = Date.now();
      const personal = detectPersonalColumns(r.table);
      const { summary } = summariseTable(r.table, personal);
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(personal).toEqual(h === "Email" ? [0] : []);
      expect(summary.columns[0]).toMatchObject({ distinct: 1, masked: h === "Email" });
    }, 30_000);
  });

  describe("workbook parts", () => {
    it("selects a later-numbered first sheet and ignores tables", async () => {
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

    it("reads a hidden first sheet, as before", async () => {
      const bytes = await rawXlsx(
        {
          "sheet1.xml": sheetXml(`<row>${inline("A1", "HIDDEN")}</row>`),
          "sheet2.xml": sheetXml(`<row>${inline("A1", "B")}</row>`),
        },
        {
          sheetTag: '<sheet name="H" sheetId="1" state="hidden" r:id="rId1"/><sheet name="S" sheetId="2" r:id="rId2"/>',
          rels: '<Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="worksheets/sheet2.xml"/>',
        },
      );
      expect(await parseDataFile(bytes, "xlsx")).toMatchObject({ ok: true, table: { headers: ["HIDDEN"] } });
    });

    it("finds shared strings named by the workbook relationships", async () => {
      const bytes = await rawXlsx(
        { "sheet1.xml": sheetXml(`<row><c r="A1" t="s"><v>0</v></c></row>`) },
        {
          rels: '<Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="strings.xml"/>',
          parts: { "xl/strings.xml": `<sst ${NS}><si><t>named</t></si></sst>` },
        },
      );
      expect(await parseDataFile(bytes, "xlsx")).toMatchObject({ ok: true, table: { headers: ["named"] } });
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

    // Over the size cap, the worksheet is reported as too large (too_many_rows) without inflating it:
    // a bomb and a genuinely huge sheet cannot be told apart, and neither is read.
    it("rejects a high-ratio XLSX before inflating", async () => {
      const bytes = await bomb();
      expect(bytes.length).toBeLessThan(200_000);
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "too_many_rows" });
    });

    it("keeps an over-cap part that is not the worksheet corrupt", async () => {
      const zip = await JSZip.loadAsync(await rawXlsx({ "sheet1.xml": sheetXml("") }));
      zip.file("xl/media/huge.bin", new Uint8Array(50 * 1024 * 1024), { compression: "DEFLATE" });
      const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "corrupt" });
    });

    it("reports an honest worksheet over the entry cap (~52,000 rows x 20 columns) as too many rows", async () => {
      const row = (r: number) =>
        `<row r="${r}">${Array.from({ length: 20 }, (_, c) => `<c r="${colLetters(c + 1)}${r}"><v>${c}</v></c>`).join("")}</row>`;
      const rows: string[] = [];
      for (let r = 1; r <= 52_000; r++) rows.push(row(r));
      const xml = sheetXml(rows.join(""));
      expect(xml.length).toBeGreaterThan(MAX_XLSX_ENTRY_BYTES);
      expect(await parseDataFile(await rawXlsx({ "sheet1.xml": xml }), "xlsx")).toEqual({ ok: false, error: "too_many_rows" });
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
      expect(await parseDataFile(bytes, "xlsx")).toEqual({ ok: false, error: "too_many_rows" });
    });
  });
});
