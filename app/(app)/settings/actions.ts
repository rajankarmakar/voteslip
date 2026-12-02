"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { audit, ipHash } from "@/lib/audit";
import { deleteAllUserData } from "@/lib/data/account";
import { saveProfile, setUiLang } from "@/lib/data/settings";
import { allow } from "@/lib/ratelimit";
import { withUser } from "@/lib/db/tenant";
import { DELETE_ALL_CONFIRM, profileSchema, UI_LANGS } from "@/lib/validation/settings";

export type SaveProfileState = { ok: boolean; message: string } | null;

const PROFILE_FIELDS = ["fullName", "phone", "address"] as const;

/** The profile card: name, phone, address. The login email is Clerk's and is not sent here. */
export async function saveProfileAction(_prev: SaveProfileState, formData: FormData): Promise<SaveProfileState> {
  const userId = await requireUser();
  // Only read known fields; anything else in the form is ignored, then .strict() guards the object.
  const raw = Object.fromEntries(PROFILE_FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) {
    const phone = parsed.error.issues.some((i) => i.path[0] === "phone");
    return { ok: false, message: phone ? "ফোন নম্বর সঠিক নয় (৬–১৫ অঙ্ক)।" : "তথ্য সঠিক নয়। আবার দেখুন।" };
  }
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false, message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  await withUser(userId, async (tx) => {
    await saveProfile(tx, userId, parsed.data);
    await audit(tx, userId, "profile.update", "user_settings", undefined, ip);
  });
  revalidatePath("/settings");
  return { ok: true, message: "সংরক্ষিত হয়েছে" };
}

/** The language card: saved at once; the whole app follows it. */
export async function setLanguageAction(raw: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const lang = z.enum(UI_LANGS).safeParse(raw);
  if (!lang.success) return { ok: false };
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false };
  await withUser(userId, async (tx) => {
    await setUiLang(tx, userId, lang.data);
    await audit(tx, userId, "settings.language", "user_settings", undefined, ip);
  });
  revalidatePath("/", "layout");
  return { ok: true };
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
  redirect("/");
}
