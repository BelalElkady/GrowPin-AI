import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Physical-direction utilities are banned; use logical ones (ms/me/ps/pe/start/end...).
export const PHYSICAL =
  /(?<![\w-])-?(?:ml|mr|pl|pr|left|right|text-left|text-right|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|border-l|border-r)(?=-|(?![\w-]))/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("logical CSS", () => {
  it("pattern self-test", () => {
    for (const s of ["ml-2","-mr-1","pl-4","pr-[3px]","left-0","right-2","text-left","text-right","border-l","border-r-2","rounded-l-md","rounded-tr-lg"])
      expect(PHYSICAL.test(s), s).toBe(true);
    for (const s of ["ms-2","me-1","ps-4","pe-3","start-0","end-2","text-start","border-s","rounded-s-md","outline-none","overflow-x-auto","translate-x-1","shadow-lg","slider-left"])
      expect(PHYSICAL.test(s), s).toBe(false);
  });

  it("no physical direction classes in src/**/*.tsx", () => {
    const offenders: string[] = [];
    for (const file of walk("src")) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        for (const tok of line.split(/[\s"'`{}()]+/)) {
          // strip variant prefixes like hover:, data-[x]:, rtl:
          const bare = tok.replace(/^(?:[\w-]+(?:\[[^\]]*\])?(?:\/[\w-]+)?:)+/, "");
          if (PHYSICAL.test(bare)) offenders.push(`${file}:${i + 1}: ${tok}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
