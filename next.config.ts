import type { NextConfig } from "next";

const config: NextConfig = {
  // A new version can be built and tried beside the one that is running: DIST=.next-check next build
  distDir: process.env.DIST || ".next",
  // The database runs inside Node on a shop's own computer and must not be bundled
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "exceljs", "bwip-js"],
  // The steps that build the tables go along with the software
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  devIndicators: false,
  poweredByHeader: false,
  // Phones in the shop's own network may open the software while it runs with "npm run dev"
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
  experimental: { authInterrupts: true, serverActions: { bodySizeLimit: "12mb" } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};
export default config;
