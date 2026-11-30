import type { NextConfig } from "next";

// Security notes (PROJECT_SPEC.md §7):
// - Do NOT enable cacheComponents / `use cache`: per-user data must never be cached.
// - Image optimizer is off (removes a class of 2026 RCE advisories).
// - Server Actions keep the default same-origin check; don't add allowedOrigins.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
