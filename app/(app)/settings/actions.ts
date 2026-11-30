"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { audit, ipHash } from "@/lib/audit";
import { deleteAllUserData } from "@/lib/data/account";
import { upsertSettings } from "@/lib/data/settings";
import { allow } from "@/lib/ratelimit";
import { withUser } from "@/lib/db/tenant";
import { DELETE_ALL_CONFIRM, settingsSchema } from "@/lib/validation/settings";

export type SaveSettingsState = { ok: boolean; message: string } | null;

const FIELDS = ["serialMode", "serialStart", "digits", "paper", "defaultLayout", "ocrLang", "retentionDays"] as const;

export async function saveSettings(_prev: SaveSettingsState, formData: FormData): Promise<SaveSettingsState> {
  const userId = await requireUser();

  // Only read known fields; anything else in the form is ignored, then .strict() guards the object.
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  if (raw.serialMode !== "custom_start") raw.serialStart = "1";

  const parsed = settingsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। আবার দেখুন।" };

  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false, message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  await withUser(userId, async (tx) => {
    await upsertSettings(tx, userId, parsed.data);
    await audit(tx, userId, "settings.update", "user_settings", undefined, ip);
  });

  revalidatePath("/settings");
  return { ok: true, message: "সংরক্ষিত হয়েছে" };
}

export type DeleteAllState = { message: string } | null;

/** "Delete all my data" (spec §8, §15 #16): every row and stored file. The Clerk account stays. */
export async function deleteAllDataAction(_prev: DeleteAllState, formData: FormData): Promise<DeleteAllState> {
  const userId = await requireUser();
  if (String(formData.get("confirm") ?? "").normalize("NFC").trim() !== DELETE_ALL_CONFIRM) {
    return { message: `নিশ্চিত করতে ঠিক "${DELETE_ALL_CONFIRM}" লিখুন।` };
  }
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  try {
    await deleteAllUserData(userId, ip);
  } catch {
    return { message: "সব মোছা যায়নি। আবার চেষ্টা করুন।" };
  }
  revalidatePath("/", "layout");
  redirect("/dashboard");
}
