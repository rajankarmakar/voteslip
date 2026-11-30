"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { deleteFormat, saveFormat } from "@/lib/data/formats";
import { allow } from "@/lib/ratelimit";
import { FORMAT_TEXT_FIELDS, formatIdSchema, formatSchema } from "@/lib/validation/formats";

export type SaveFormatState = { ok: boolean; message: string } | null;

const FIELDS = ["id", "name", ...FORMAT_TEXT_FIELDS, "imageColor", "isActive"] as const;

export async function saveFormatAction(_prev: SaveFormatState, formData: FormData): Promise<SaveFormatState> {
  const userId = await requireUser();

  // Only read known fields; .strict() then guards the object.
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = formatSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। ফরম্যাটের নাম দিন, লেখা বেশি লম্বা কিনা দেখুন।" };

  const ip = await ipHash();
  if (!(await allow("formats", userId, ip))) {
    return { ok: false, message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  }
  const id = await saveFormat(userId, parsed.data, ip);
  if (!id) return { ok: false, message: "ফরম্যাট পাওয়া যায়নি।" };

  revalidatePath("/formats");
  if (parsed.data.id) return { ok: true, message: "সংরক্ষিত হয়েছে" };
  // New format: open it under its own id (the form remounts; `saved=1` shows the message).
  redirect(`/formats?id=${id}&saved=1`, RedirectType.replace);
}

export async function deleteFormatAction(id: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const parsed = formatIdSchema.safeParse(id);
  if (!parsed.success) return { ok: false };
  const ok = await deleteFormat(userId, parsed.data, await ipHash());
  revalidatePath("/formats");
  return { ok };
}
