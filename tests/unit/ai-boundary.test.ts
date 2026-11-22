import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(path.join(process.cwd(), "src"));
const rel = (f: string) => path.relative(process.cwd(), f).replaceAll("\\", "/");

describe("AI module boundary", () => {
  it("only src/lib/ai/env.ts reads OPENROUTER_API_KEY", () => {
    const offenders = files.filter(
      (f) => readFileSync(f, "utf8").includes("OPENROUTER_API_KEY") && rel(f) !== "src/lib/ai/env.ts",
    );
    expect(offenders.map(rel)).toEqual([]);
  });

  it("no client component imports @/lib/ai", () => {
    const offenders = files.filter((f) => {
      const s = readFileSync(f, "utf8");
      return /^\s*["']use client["']/m.test(s) && /from\s+["']@\/lib\/ai/.test(s);
    });
    expect(offenders.map(rel)).toEqual([]);
  });
});
