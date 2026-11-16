import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // The dev server compiles on demand; too many parallel workers cause timeouts.
  workers: 4,
  use: { baseURL: "http://localhost:3000" },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/en",
    reuseExistingServer: true,
  },
});
