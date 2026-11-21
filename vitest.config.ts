import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    // The default worker pools crash at startup on Windows + Node 22 ("reading 'config'").
    pool: "vmThreads",
    server: { deps: { inline: ["next-intl"] } },
    passWithNoTests: true,
  },
});
