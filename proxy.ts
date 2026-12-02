import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { buildCsp, clerkFrontendApiHost, generateNonce } from "@/lib/security/csp";
import { storageConfig, storageOrigin } from "@/lib/storage-config";

// Convenience redirect only. Real authorization is requireUser() in every
// server entry point (spec §7: the proxy is never the only check).
// API routes are not redirected: each handler checks auth itself and answers 401 JSON.
// /p/<code> is the slip's QR page: public on purpose (shows only that list's poster).
const isPublic = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)", "/api(.*)", "/p/(.*)"]);
// Development-only OCR harness (no data access; the page itself 404s in production).
const isDevTool = createRouteMatcher(["/dev(.*)"]);

const clerkHost = clerkFrontendApiHost(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const isDev = process.env.NODE_ENV !== "production";

// Browser uploads go straight to storage via presigned URLs (R2, Railway Bucket, or local S3).
const storageHost = storageOrigin(storageConfig());
const storage = storageHost ? [storageHost] : [];

export default clerkMiddleware(
  async (auth, req) => {
    if (!isPublic(req) && !(isDev && isDevTool(req))) {
      await auth.protect();
    }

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
