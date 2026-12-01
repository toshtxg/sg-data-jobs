import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // /ai-skills and /market-pulse pull every listing with its description
  // (~42k rows from Supabase), which takes about a minute.
  staticPageGenerationTimeout: 180,
  experimental: {
    // Every page loads the full listings set from Supabase. Render them in one
    // worker, two at a time, so the build shares one load instead of
    // hammering the database with parallel full scans.
    staticGenerationMinPagesPerWorker: 25,
    staticGenerationMaxConcurrency: 2,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
