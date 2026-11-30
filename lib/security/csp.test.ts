import { describe, expect, test } from "bun:test";
import { buildCsp, clerkFrontendApiHost, generateNonce } from "./csp";

describe("clerkFrontendApiHost", () => {
  test("decodes the host from a publishable key", () => {
    const key = "pk_test_" + btoa("happy-cat-12.clerk.accounts.dev$");
    expect(clerkFrontendApiHost(key)).toBe("happy-cat-12.clerk.accounts.dev");
  });
  test("rejects malformed keys", () => {
    expect(clerkFrontendApiHost(undefined)).toBeNull();
    expect(clerkFrontendApiHost("sk_test_abc")).toBeNull();
    expect(clerkFrontendApiHost("pk_test_" + btoa("evil.com; script-src *$"))).toBeNull();
  });
});

describe("buildCsp (production)", () => {
  const csp = buildCsp({ nonce: "abc123", isDev: false, clerkHost: "x.clerk.accounts.dev" });
  const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src "))!;

  test("script-src is nonce + strict-dynamic, no unsafe-inline/unsafe-eval (spec §15 #9)", () => {
    expect(scriptSrc).toContain("'nonce-abc123'");
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toMatch(/'unsafe-eval'/);
  });
  test("locks framing, objects, base and forms", () => {
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
      expect(csp).toContain(d);
    }
  });
  test("allows the Clerk frontend API", () => {
    expect(csp).toContain("https://x.clerk.accounts.dev");
  });
});

test("nonces are unique and HTML-safe", () => {
  const a = generateNonce();
  expect(a).not.toBe(generateNonce());
  expect(a).toMatch(/^[A-Za-z0-9+/=]+$/);
});
