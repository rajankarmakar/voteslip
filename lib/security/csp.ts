// Content-Security-Policy builder (PROJECT_SPEC.md §7 "HTTP headers").
// Pure function so it can be unit-tested; used by proxy.ts.

/** Clerk publishable keys are `pk_(test|live)_<base64("<frontend-api-host>$")>`. */
export function clerkFrontendApiHost(publishableKey: string | undefined): string | null {
  const m = publishableKey?.match(/^pk_(test|live)_(.+)$/);
  if (!m) return null;
  try {
    const host = atob(m[2]).replace(/\$$/, "");
    return /^[a-z0-9.-]+$/i.test(host) ? host : null;
  } catch {
    return null;
  }
}

export type CspOptions = {
  nonce: string;
  isDev: boolean;
  clerkHost: string | null;
  /** Extra origins added by later features (R2, Sentry). */
  extraImg?: string[];
  extraConnect?: string[];
};

export function buildCsp({ nonce, isDev, clerkHost, extraImg = [], extraConnect = [] }: CspOptions): string {
  const clerk = clerkHost ? [`https://${clerkHost}`] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // strict-dynamic: only nonce'd scripts (and what they load) run. No unsafe-inline / unsafe-eval in prod.
    // wasm-unsafe-eval is needed only for Tesseract's WebAssembly (spec §7).
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      "'wasm-unsafe-eval'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    "worker-src": ["'self'", "blob:"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "blob:", "data:", "https://img.clerk.com", ...extraImg],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...clerk, "https://*.protect.clerk.com", ...extraConnect, ...(isDev ? ["ws:"] : [])],
    // Clerk bot protection (Cloudflare Turnstile) runs in a frame.
    "frame-src": ["'self'", "https://challenges.cloudflare.com", ...clerk],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
  };
  if (!isDev) directives["upgrade-insecure-requests"] = [];

  return Object.entries(directives)
    .map(([k, v]) => (v.length ? `${k} ${v.join(" ")}` : k))
    .join("; ");
}

export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
