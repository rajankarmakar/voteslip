import "server-only";
import { eq } from "drizzle-orm";
import { userSettings } from "@/lib/db/schema";
import { withUser, type Tx } from "@/lib/db/tenant";
import { DEFAULT_SETTINGS, LAYOUTS, type SettingsInput } from "@/lib/validation/settings";

export async function getSettings(userId: string): Promise<SettingsInput> {
  const [row] = await withUser(userId, (tx) =>
    tx.select().from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1),
  );
  if (!row) return DEFAULT_SETTINGS;
  return {
    serialMode: row.serialMode,
    serialStart: row.serialStart,
    digits: row.digits,
    paper: row.paper,
    defaultLayout: (LAYOUTS as readonly string[]).includes(row.defaultLayout)
      ? (row.defaultLayout as SettingsInput["defaultLayout"])
      : DEFAULT_SETTINGS.defaultLayout,
    ocrLang: row.ocrLang,
    retentionDays: row.retentionDays,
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
