import { defineConfig } from "@playwright/test";

// E2E runs against a production build (`next start`): the dev server compiles
// on demand, which made parallel specs race on slow first loads and hydration.
// To use an already-running server instead, start it on :3000 first; it is
// reused when CI is not set.
//
// The email-confirmation spec (e2e/confirm/) needs the local stack running
// with confirmations ON, while every other spec needs them OFF. It only runs
// through `npm run e2e:confirm`, which restarts the stack accordingly and sets
// E2E_CONFIRM=1.
const confirmMode = process.env.E2E_CONFIRM === "1";

export default defineConfig({
  testDir: confirmMode ? "e2e/confirm" : "e2e",
  testIgnore: confirmMode ? [] : ["confirm/**"],
  use: { baseURL: "http://localhost:3000" },
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000/en",
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
