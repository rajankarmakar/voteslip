import "server-only";
import { eq } from "drizzle-orm";
import { userSettings } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { DEFAULT_SETTINGS, type SettingsInput } from "@/lib/validation/settings";
import type { SlipText } from "@/lib/validation/slip";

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
