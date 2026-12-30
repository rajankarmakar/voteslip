import "server-only";
import { eq } from "drizzle-orm";
import { userSettings } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { DEFAULT_SETTINGS, type Profile, type ProfileInput, type SettingsInput, type UiLang } from "@/lib/validation/settings";
import type { SlipText } from "@/lib/validation/slip";
import type { StyleBook } from "@/lib/slips/text-style";

export async function getSettings(userId: string): Promise<SettingsInput> {
  const [row] = await withUser(userId, (tx) =>
    tx.select().from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1),
  );
  if (!row) return DEFAULT_SETTINGS;
  return {
    digits: row.digits,
    ocrLang: row.ocrLang,
    retentionDays: row.retentionDays,
    slipLine1: row.slipLine1,
    slipLine2: row.slipLine2,
    slipFooter: row.slipFooter,
    perPage: row.perPage,
    textStyle: row.textStyle,
  };
}

/** Upsert inside an existing withUser transaction. `input` must already be Zod-validated. */
export async function upsertSettings(tx: Tx, userId: string, input: SettingsInput) {
  const values = { ...input, updatedAt: new Date() };
  await tx
    .insert(userSettings)
    .values({ ownerId: userId, ...values })
    .onConflictDoUpdate({ target: userSettings.ownerId, set: values });
}

/**
 * Save only the shared slip defaults (the home form's step 2 and per-page choice), keeping
 * the user's other settings. `input` must already be Zod-validated.
 */
export async function updateSlipDefaults(userId: string, input: SlipText) {
  await withUser(userId, async (tx) => {
    const [row] = await tx.select({ id: userSettings.ownerId }).from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1);
    if (row) await tx.update(userSettings).set({ ...input, updatedAt: new Date() }).where(eq(userSettings.ownerId, userId));
    else await upsertSettings(tx, userId, { ...DEFAULT_SETTINGS, ...input });
  });
}

/** Save the user's text sizes and weights only (the home form saves each change at once). */
export async function saveTextStyle(userId: string, textStyle: StyleBook) {
  await withUser(userId, (tx) => patchSettings(tx, userId, { textStyle }));
}

/** The Settings page's profile and app language (migration 0017). */
export async function getProfile(userId: string): Promise<Profile> {
  const [row] = await withUser(userId, (tx) =>
    tx
      .select({ fullName: userSettings.fullName, phone: userSettings.phone, address: userSettings.address, uiLang: userSettings.uiLang })
      .from(userSettings)
      .where(eq(userSettings.ownerId, userId))
      .limit(1),
  );
  return row ?? { fullName: null, phone: null, address: null, uiLang: "bn" };
}

/** Save part of the profile row, creating it with the defaults when the user has none yet. */
async function patchSettings(tx: Tx, userId: string, patch: Partial<ProfileInput> & { uiLang?: UiLang; textStyle?: StyleBook }) {
  const values = { ...patch, updatedAt: new Date() };
  await tx
    .insert(userSettings)
    .values({ ownerId: userId, ...DEFAULT_SETTINGS, ...values })
    .onConflictDoUpdate({ target: userSettings.ownerId, set: values });
}

/** `input` must already be Zod-validated. */
export function saveProfile(tx: Tx, userId: string, input: ProfileInput) {
  return patchSettings(tx, userId, input);
}

export function setUiLang(tx: Tx, userId: string, uiLang: UiLang) {
  return patchSettings(tx, userId, { uiLang });
}
