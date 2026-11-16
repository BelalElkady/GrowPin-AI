import { defineConfig } from "@playwright/test";

// E2E runs against a production build (`next start`): the dev server compiles
// on demand, which made parallel specs race on slow first loads and hydration.
// To use an already-running server instead, start it on :3000 first; it is
// reused when CI is not set.
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000/en",
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
