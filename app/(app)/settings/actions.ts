"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { audit, ipHash } from "@/lib/audit";
import { upsertSettings } from "@/lib/data/settings";
import { withUser } from "@/lib/db/tenant";
import { settingsSchema } from "@/lib/validation/settings";

export type SaveSettingsState = { ok: boolean; message: string } | null;

const FIELDS = ["serialMode", "serialStart", "digits", "paper", "defaultLayout", "ocrLang", "retentionDays"] as const;

export async function saveSettings(_prev: SaveSettingsState, formData: FormData): Promise<SaveSettingsState> {
  const userId = await requireUser();

  // Only read known fields; anything else in the form is ignored, then .strict() guards the object.
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  if (raw.serialMode !== "custom_start") raw.serialStart = "1";

  const parsed = settingsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। আবার দেখুন।" };

  // TODO(PR 5): rate limit settings writes 60/hour once Upstash is wired in (spec §7).
  const ip = await ipHash();
  await withUser(userId, async (tx) => {
    await upsertSettings(tx, userId, parsed.data);
    await audit(tx, userId, "settings.update", "user_settings", undefined, ip);
  });

  revalidatePath("/settings");
  return { ok: true, message: "সংরক্ষিত হয়েছে" };
}
