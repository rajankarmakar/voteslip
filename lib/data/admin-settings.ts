import "server-only";
import { appSettings, appSettingsHistory } from "@/lib/db/schema";
import { audit } from "@/lib/audit";
import { withUser } from "@/lib/db/tenant";
import type { AppSettingsInput } from "@/lib/validation/admin";

// Prices and payment numbers (app_settings, 0021): every signed-in user reads them (the
// Upgrade page); only the admin changes them. Each save keeps what changed in
// app_settings_history (0023), which the activity log shows, and an audit row.

export type AppSettings = AppSettingsInput & { freePdfsPerMonth: number };

const FIELDS = ["price6mBdt", "price12mBdt", "bkashNumber", "contactPhone", "paymentNote"] as const;
export type SettingsField = (typeof FIELDS)[number];

export async function getAppSettings(userId: string): Promise<AppSettings> {
  return withUser(userId, async (tx) => {
    const [s] = await tx
      .select({
        price6mBdt: appSettings.price6mBdt,
        price12mBdt: appSettings.price12mBdt,
        bkashNumber: appSettings.bkashNumber,
        contactPhone: appSettings.contactPhone,
        paymentNote: appSettings.paymentNote,
        freePdfsPerMonth: appSettings.freePdfsPerMonth,
      })
      .from(appSettings);
    return s ?? { price6mBdt: null, price12mBdt: null, bkashNumber: null, contactPhone: null, paymentNote: null, freePdfsPerMonth: 3 };
  });
}

/** Save as the admin. Returns the fields that changed (none: nothing was written). */
export async function saveAppSettings(adminId: string, input: AppSettingsInput, ip?: string | null): Promise<SettingsField[]> {
  return withUser(adminId, async (tx) => {
    const [old] = await tx.select().from(appSettings).for("update");
    const changes: Record<string, [string | number | null, string | number | null]> = {};
    for (const f of FIELDS) if ((old?.[f] ?? null) !== input[f]) changes[f] = [old?.[f] ?? null, input[f]];
    const changed = Object.keys(changes) as SettingsField[];
    if (changed.length === 0) return [];
    await tx.update(appSettings).set({ ...input, updatedAt: new Date(), updatedBy: adminId });
    await tx.insert(appSettingsHistory).values({ changedBy: adminId, changes });
    await audit(tx, adminId, "admin.settings", "app_settings", changed.join(","), ip);
    return changed;
  });
}
