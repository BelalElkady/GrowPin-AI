import type { Table } from "./mask";

export const MAX_ROWS = 100_000;
export const MAX_COLUMNS = 500;
// rows x columns bound for the parsed table and for the <c> elements an XLSX sheet may hold.
export const MAX_CELLS = 2_000_000;
// Total characters across all retained cells. XLSX cells can reference one long shared string many
// times; this keeps the text that later passes (masking, summaries) walk linear in the upload cap.
export const MAX_TABLE_CHARS = 100 * 1024 * 1024;

/** Task 7 maps `too_many_columns` to the existing `unsupported` parse error. */
export type DataParseError = "no_text" | "corrupt" | "too_many_rows" | "too_many_columns";
export type DataParseResult = { ok: true; table: Table } | { ok: false; error: DataParseError };

export class ParseFailure extends Error {
  constructor(readonly code: DataParseError) {
    super(code);
  }
}

// Postgres text and jsonb reject NUL, so it never reaches storage.
export function clean(v: string): string {
  return v.replace(/\u0000/g, "");
}

export const isBlank = (v: string) => clean(v).trim() === "";

// Accumulates rows under the caps. The first non-blank row is the header; later rows are
// padded or trimmed to its width as they arrive, so nothing wider is ever retained.
export class TableBuilder {
  headers: string[] | null = null;
  readonly rows: string[][] = [];
  private chars = 0;

  get width(): number {
    return this.headers?.length ?? 0;
  }

  push(raw: string[]): void {
    // Blank test and width checks run on the source row; only header-width cells are ever copied.
    if (!raw.some((v) => !isBlank(v))) return;
    const headers = this.headers;
    if (!headers) {
      let width = raw.length;
      while (width > 0 && isBlank(raw[width - 1])) width--;
      if (width > MAX_COLUMNS) throw new ParseFailure("too_many_columns");
      this.headers = raw.slice(0, width).map((h, i) => (isBlank(h) ? `column_${i + 1}` : clean(h)));
      return;
    }
    if (this.rows.length >= MAX_ROWS) throw new ParseFailure("too_many_rows");
    if ((this.rows.length + 1) * headers.length > MAX_CELLS) throw new ParseFailure("too_many_rows");
    for (let i = 0; i < headers.length; i++) this.chars += raw[i]?.length ?? 0;
    if (this.chars > MAX_TABLE_CHARS) throw new ParseFailure("too_many_rows");
    this.rows.push(headers.map((_, i) => clean(raw[i] ?? "")));
  }

  result(): DataParseResult {
    if (!this.headers) return { ok: false, error: "no_text" };
    return { ok: true, table: { headers: this.headers, rows: this.rows } };
  }
}
