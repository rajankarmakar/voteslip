// scripts/admin-seed.ts: finding THE admin's Clerk account by verified email (no network: a
// fake Clerk answers). Emails are example.com only; the repo never names a real account.
import { describe, expect, test } from "bun:test";
import { findClerkUserId, normalizeEmail } from "../../scripts/admin-seed";

const user = (id: string, ...emails: [string, string | null][]) => ({
  id,
  email_addresses: emails.map(([email_address, status]) => ({ email_address, verification: status ? { status } : null })),
});

/** A Clerk that returns `users` for any email filter, and records what was asked. */
function fakeClerk(users: unknown[], status = 200) {
  const asked: { url: string; auth: string | null }[] = [];
  const f = (async (url: URL, init?: RequestInit) => {
    asked.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(users), { status });
  }) as unknown as typeof fetch;
  return { f, asked };
}

describe("normalizeEmail", () => {
  test("trims and lower-cases", () => {
    expect(normalizeEmail("  Admin@Example.COM ")).toBe("admin@example.com");
  });
  test("refuses empty or malformed", () => {
    for (const bad of [undefined, "", "admin", "a@b", "a b@example.com"]) expect(() => normalizeEmail(bad)).toThrow(/valid email/);
  });
});

describe("findClerkUserId", () => {
  test("asks Clerk by email with the secret key and returns the owner's id", async () => {
    const { f, asked } = fakeClerk([user("user_1", ["Admin@Example.com", "verified"])]);
    expect(await findClerkUserId("admin@example.com", "sk_test_x", f)).toBe("user_1");
    expect(asked).toEqual([{ url: "https://api.clerk.com/v1/users?email_address=admin%40example.com", auth: "Bearer sk_test_x" }]);
  });

  test("an unverified address is not proof of ownership", async () => {
    const { f } = fakeClerk([user("user_1", ["admin@example.com", "unverified"]), user("user_2", ["admin@example.com", null])]);
    await expect(findClerkUserId("admin@example.com", "k", f)).rejects.toThrow(/sign in to the app once/);
  });

  test("no account, or a different address only", async () => {
    await expect(findClerkUserId("admin@example.com", "k", fakeClerk([]).f)).rejects.toThrow(/no Clerk account/);
    const other = fakeClerk([user("user_1", ["other@example.com", "verified"])]);
    await expect(findClerkUserId("admin@example.com", "k", other.f)).rejects.toThrow(/no Clerk account/);
  });

  test("two accounts with it: refused rather than guessed", async () => {
    const { f } = fakeClerk([user("user_1", ["admin@example.com", "verified"]), user("user_2", ["admin@example.com", "verified"])]);
    await expect(findClerkUserId("admin@example.com", "k", f)).rejects.toThrow(/more than one/);
  });

  test("a bad key says so", async () => {
    await expect(findClerkUserId("admin@example.com", "k", fakeClerk([], 401).f)).rejects.toThrow(/401.*CLERK_SECRET_KEY/);
  });
});
