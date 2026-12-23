import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { buildCsp, clerkFrontendApiHost, generateNonce } from "@/lib/security/csp";
import { storageConfig, storageOrigin } from "@/lib/storage-config";

// No auth checks here (Clerk deprecated createRouteMatcher: path matching can drift from how
// Next.js routes). clerkMiddleware() only makes auth() work downstream. Every resource checks
// for itself (spec §7): the (app) layout redirects signed-out visitors to /sign-in, each page,
// Server Action and API route calls requireUser*() / requireAdmin*(), and /admin answers 404 to
// anyone but the super admin. Public on purpose: /sign-in, /sign-up, /p/<code> (the QR page),
// /dev (404s in production), the Clerk webhook (signature) and cron (secret).

const clerkHost = clerkFrontendApiHost(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const isDev = process.env.NODE_ENV !== "production";

// Browser uploads go straight to storage via presigned URLs (R2, Railway Bucket, or local S3).
const storageHost = storageOrigin(storageConfig());
const storage = storageHost ? [storageHost] : [];

export default clerkMiddleware(
  async (_auth, req) => {
    const nonce = generateNonce();
    const csp = buildCsp({ nonce, isDev, clerkHost, extraConnect: storage, extraImg: storage });

    // Next.js and Clerk read the nonce from these request headers to tag their scripts.
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("content-security-policy", csp);

    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("Content-Security-Policy", csp);
    // Never cache HTML or API responses (per-user data).
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  },
  { signInUrl: "/sign-in" },
);

export const config = {
  matcher: [
    // Everything except Next internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|pdfjs/|tesseract/|.*\\.(?:css|js|woff2?|png|jpe?g|webp|svg|ico|traineddata|wasm|map)$).*)",
    "/(api|trpc)(.*)",
  ],
};
