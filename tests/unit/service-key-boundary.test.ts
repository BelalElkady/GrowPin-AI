import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

const rel = (f: string) => path.relative(process.cwd(), f).replaceAll("\\", "/");
const src = walk(path.join(process.cwd(), "src")).map(rel);
const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");

describe("service-role key boundary (README rule 6)", () => {
  it("only src/worker/env.ts and scripts/ read SUPABASE_SERVICE_ROLE_KEY", () => {
    const offenders = src.filter((f) => read(f).includes("SUPABASE_SERVICE_ROLE_KEY") && f !== "src/worker/env.ts");
    expect(offenders).toEqual([]);
    expect(read("src/worker/env.ts")).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("src/app, src/components and src/lib import src/worker only with import type", () => {
    const web = src.filter((f) => /^src\/(app|components|lib)\//.test(f));
    const offenders = web.filter((f) =>
      read(f)
        .split("\n")
        .some((line) => /from\s+["'](@\/worker|[./]+\/worker)/.test(line) && !/^\s*import\s+type\s/.test(line)),
    );
    expect(offenders).toEqual([]);
  });

  it("no file under src/worker contains 'use client'", () => {
    const offenders = src.filter((f) => f.startsWith("src/worker/") && /["']use client["']/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});
