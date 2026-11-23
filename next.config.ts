import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { readPublicEnv } from "./src/lib/env";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // A self-contained server (server.js plus only the files it needs) for the Docker image.
  output: "standalone",
  // PDFs are read by pdf.js in a separate Node process (src/lib/files/parse-pdf.ts), which loads
  // this file at run time; nothing imports it, so the trace must include it explicitly.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/unpdf/dist/pdfjs.mjs", "./node_modules/unpdf/package.json", "./node_modules/unpdf/dist/index.cjs"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default function config(phase: string): NextConfig {
  // Fail the production build (and `next start`) early, with the variable's
  // name, instead of shipping a bundle that points at nothing or localhost.
  if (phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER)
    readPublicEnv({ ...process.env, NODE_ENV: "production" });
  return withNextIntl(nextConfig);
}
