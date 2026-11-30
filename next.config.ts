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
  // Static security headers on every response. CSP (needs a per-request nonce)
  // and Cache-Control are set in proxy.ts.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-site" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        // Self-hosted pdf.js worker/fonts (public, same for every user). Not content-hashed,
        // so cache for a day rather than forever.
        source: "/:dir(pdfjs|tesseract)/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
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

export default nextConfig;
