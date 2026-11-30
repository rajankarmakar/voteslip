import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { buildCsp, clerkFrontendApiHost, generateNonce } from "@/lib/security/csp";

// Convenience redirect only. Real authorization is requireUser() in every
// server entry point (spec §7: the proxy is never the only check).
const isPublic = createRouteMatcher(["/sign-in(.*)", "/api/webhooks(.*)", "/api/cron(.*)"]);

const clerkHost = clerkFrontendApiHost(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const isDev = process.env.NODE_ENV !== "production";

export default clerkMiddleware(
  async (auth, req) => {
    if (!isPublic(req)) {
      await auth.protect();
    }

    const nonce = generateNonce();
    const csp = buildCsp({ nonce, isDev, clerkHost });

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
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:css|js|woff2?|png|jpe?g|webp|ico|traineddata|wasm|map)$).*)",
    "/(api|trpc)(.*)",
  ],
};
