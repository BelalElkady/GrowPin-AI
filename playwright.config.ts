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
  // Waits for a page to settle get 15 s: the suite runs browsers, a worker and a database side by
  // side, and the default 5 s is too tight on a busy machine (a slow redirect is not a failure).
  expect: { timeout: 15_000 },
  use: { baseURL: "http://localhost:3000" },
  webServer: [
    {
      // Fixture site for the website-reading spec (e2e/knowledge-website.spec.ts).
      command: "node e2e/fixtures/site-server.mjs",
      url: "http://127.0.0.1:3999/",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: "npm run build && npm run start",
      url: "http://localhost:3000/en",
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      // E2E only, and server-side only (never NEXT_PUBLIC_*): the app may fetch the fixture site on
      // 127.0.0.1, and model calls return canned output (AI_FAKE_TRANSPORT); runs are driven
      // by e2e's local runner. Both are ignored on a production host.
      env: { WEBSITE_FETCH_ALLOW_HOSTS: "127.0.0.1:3999", AI_FAKE_TRANSPORT: "1" },
    },
  ],
});
