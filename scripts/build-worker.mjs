// Bundles the worker process (src/worker/main.ts) into one file, dist/worker.mjs, for the
// production image. Path aliases (@/...) come from tsconfig.json; JSON imports are inlined.
import { build } from "esbuild";

await build({
  entryPoints: ["src/worker/main.ts"],
  outfile: "dist/worker.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  tsconfig: "tsconfig.json",
  // Some dependencies still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __growpinRequire } from 'node:module'; const require = __growpinRequire(import.meta.url);" },
  logLevel: "info",
});
