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
    await tenant.withUser(A, (tx) => mod.upsertSettings(tx, A, { ...DEFAULT_SETTINGS, digits: "en", ocrLang: "ben+eng" }));
    await tenant.withUser(B, (tx) => mod.upsertSettings(tx, B, { ...DEFAULT_SETTINGS, retentionDays: 7 }));
    const a = await mod.getSettings(A);
    const b = await mod.getSettings(B);
    expect([a.digits, a.ocrLang, a.retentionDays]).toEqual(["en", "ben+eng", 90]);
    expect([b.digits, b.ocrLang, b.retentionDays]).toEqual(["bn", "ben", 7]);
  });

  test("upsert updates instead of duplicating", async () => {
    await tenant.withUser(A, (tx) => mod.upsertSettings(tx, A, { ...DEFAULT_SETTINGS, retentionDays: 30 }));
    expect((await mod.getSettings(A)).retentionDays).toBe(30);
  });

  test("a user's upsert cannot write another user's row", async () => {
    // userId passed to upsert differs from the transaction's user: RLS WITH CHECK rejects it.
    await expect(tenant.withUser(B, (tx) => mod.upsertSettings(tx, A, DEFAULT_SETTINGS))).rejects.toThrow();
  });

  test("profile and language: defaults, saved per user, other settings kept", async () => {
    const C = "user_settings_C";
    const { userSettings } = await import("@/lib/db/schema");
    await tenant.withUser(C, (tx) => tx.delete(userSettings));
    expect(await mod.getProfile(C)).toEqual({ fullName: null, phone: null, address: null, uiLang: "bn" });

    // a first save creates the row with the defaults
    await tenant.withUser(C, (tx) => mod.saveProfile(tx, C, { fullName: "রহিম উদ্দিন", phone: "01712345678", address: null }));
    expect(await mod.getProfile(C)).toEqual({ fullName: "রহিম উদ্দিন", phone: "01712345678", address: null, uiLang: "bn" });
    expect(await mod.getSettings(C)).toEqual(DEFAULT_SETTINGS);

    await tenant.withUser(C, (tx) => mod.setUiLang(tx, C, "en"));
    await tenant.withUser(A, (tx) => mod.saveProfile(tx, A, { fullName: "A", phone: null, address: "ঢাকা" }));
    expect(await mod.getProfile(C)).toMatchObject({ fullName: "রহিম উদ্দিন", uiLang: "en" }); // language kept the profile
    expect(await mod.getProfile(A)).toEqual({ fullName: "A", phone: null, address: "ঢাকা", uiLang: "bn" });
    expect((await mod.getSettings(A)).retentionDays).toBe(30); // the profile kept the old settings
    await tenant.withUser(C, (tx) => tx.delete(userSettings));
  });
});
