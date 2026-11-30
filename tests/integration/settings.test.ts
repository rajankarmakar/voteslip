// Spec §13 "Two test users have different saved settings". Uses the TEST database.
import { beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "@/lib/validation/settings";

describe.skipIf(!process.env.TEST_DATABASE_URL)("user settings", () => {
  const A = "user_settings_A";
  const B = "user_settings_B";
  let mod: typeof import("@/lib/data/settings");
  let tenant: typeof import("@/lib/db/tenant");

  beforeAll(async () => {
    mod = await import("@/lib/data/settings");
    tenant = await import("@/lib/db/tenant");
    const { userSettings } = await import("@/lib/db/schema");
    for (const u of [A, B]) await tenant.withUser(u, (tx) => tx.delete(userSettings));
  });

  test("new user gets defaults", async () => {
    expect(await mod.getSettings(A)).toEqual(DEFAULT_SETTINGS);
  });

  test("two users keep different settings", async () => {
    await tenant.withUser(A, (tx) => mod.upsertSettings(tx, A, { ...DEFAULT_SETTINGS, digits: "en", paper: "A3" }));
    await tenant.withUser(B, (tx) =>
      mod.upsertSettings(tx, B, { ...DEFAULT_SETTINGS, serialMode: "custom_start", serialStart: 500 }),
    );
    const a = await mod.getSettings(A);
    const b = await mod.getSettings(B);
    expect([a.digits, a.paper, a.serialMode]).toEqual(["en", "A3", "list_order"]);
    expect([b.digits, b.paper, b.serialMode, b.serialStart]).toEqual(["bn", "A4", "custom_start", 500]);
  });

  test("upsert updates instead of duplicating", async () => {
    await tenant.withUser(A, (tx) => mod.upsertSettings(tx, A, { ...DEFAULT_SETTINGS, retentionDays: 30 }));
    expect((await mod.getSettings(A)).retentionDays).toBe(30);
  });

  test("a user's upsert cannot write another user's row", async () => {
    // userId passed to upsert differs from the transaction's user: RLS WITH CHECK rejects it.
    await expect(tenant.withUser(B, (tx) => mod.upsertSettings(tx, A, DEFAULT_SETTINGS))).rejects.toThrow();
  });
});
