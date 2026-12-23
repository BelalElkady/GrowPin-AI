import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { readPublicEnv } from "./src/lib/env";
import { securityHeaders } from "./src/lib/security/headers";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // A self-contained server (server.js plus only the files it needs) for the Docker image.
  output: "standalone",
  // PDFs are read by pdf.js in a separate Node process (src/lib/files/parse-pdf.ts), which loads
  // this file at run time; nothing imports it, so the trace must include it explicitly.
  outputFileTracingIncludes: {
    "/**": ["./node_modules/unpdf/dist/pdfjs.mjs", "./node_modules/unpdf/package.json", "./node_modules/unpdf/dist/index.cjs"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NODE_ENV !== "production") }];
  },
  // A client's page moved to /projects; links in emails already sent still open. The query goes along.
  async redirects() {
    return [{ source: "/:locale(en|ar)/app/:agencyId/clients/:path*", destination: "/:locale/app/:agencyId/projects/:path*", permanent: true }];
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
