import { execSync } from "node:child_process";
import { defineConfig } from "@playwright/test";

// The e2e app always talks to the LOCAL Supabase stack, whatever .env.local says (it may point at
// the hosted project). Values already in the environment win over .env files in Next.js, so the
// local URL and anon key are read from `supabase status` and handed to the app server below.
// Workers load this config again; they inherit the values from the runner, so status runs once.
function localSupabase(): { url: string; anonKey: string } {
  if (!process.env.E2E_LOCAL_SUPABASE_URL || !process.env.E2E_LOCAL_SUPABASE_ANON_KEY) {
    const status = execSync("npx supabase status -o env", { encoding: "utf8" });
    const read = (key: string) => new RegExp(`^${key}="?([^"\\r\\n]+)"?`, "m").exec(status)?.[1];
    const url = read("API_URL");
    const anonKey = read("ANON_KEY");
    if (!url || !anonKey) throw new Error("e2e: start the local stack first (npx supabase start)");
    process.env.E2E_LOCAL_SUPABASE_URL = url;
    process.env.E2E_LOCAL_SUPABASE_ANON_KEY = anonKey;
  }
  const url = process.env.E2E_LOCAL_SUPABASE_URL;
  const { hostname } = new URL(url);
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(`e2e: refusing to run against a non-local Supabase (${hostname})`);
  }
  return { url, anonKey: process.env.E2E_LOCAL_SUPABASE_ANON_KEY! };
}
const supabase = localSupabase();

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
      // Fake Meta (Instagram and Facebook sign-in and Graph API) for e2e/accounts.spec.ts and runs.
      command: "node e2e/fixtures/meta-server.mjs",
      url: "http://127.0.0.1:3998/",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      // Pretend HubSpot and Odoo for e2e/systems.spec.ts. Only the worker's local runner calls them, never
      // the website, which only has to accept the address.
      command: "node e2e/fixtures/systems-server.mjs",
      url: "http://127.0.0.1:3997/",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: "npm run build && npm run start",
      url: "http://localhost:3000/en",
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      // E2E only, and server-side only: the app may fetch the fixture site on 127.0.0.1, and model
      // calls return canned output (AI_FAKE_TRANSPORT); runs are driven by e2e's local runner.
      // Both are ignored on a production host. The NEXT_PUBLIC_* values point the build at the
      // local stack (see localSupabase above); a reused server must have been built the same way.
      env: {
        WEBSITE_FETCH_ALLOW_HOSTS: "127.0.0.1:3999,127.0.0.1:3997",
        AI_FAKE_TRANSPORT: "1",
        // A test Meta app whose sign-in and Graph API are the fake server above (ignored on a
        // production host).
        META_APP_ID: "test-app",
        META_APP_SECRET: "test-secret",
        META_FAKE_BASE_URL: "http://127.0.0.1:3998",
        NEXT_PUBLIC_SUPABASE_URL: supabase.url,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
        NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      },
    },
  ],
});
