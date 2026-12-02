"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { removePoster, updateListDetails } from "@/lib/data/lists";
import { allow } from "@/lib/ratelimit";
import { documentIdSchema } from "@/lib/validation/documents";
import { listDetailsSchema } from "@/lib/validation/slip";

export type SaveDetailsState = { ok: boolean; message: string } | null;

const FIELDS = ["centerName", "areaName", "wardNo", "slipLine1", "slipLine2", "slipFooter", "perPage"] as const;
const BUSY = "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।";

export async function saveDetailsAction(_prev: SaveDetailsState, formData: FormData): Promise<SaveDetailsState> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(formData.get("documentId"));
  // Only known fields are read; .strict() then guards the object.
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = listDetailsSchema.safeParse(raw);
  if (!id.success || !parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। আবার দেখুন।" };

  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false, message: BUSY };
  if (!(await updateListDetails(userId, id.data, parsed.data, ip))) return { ok: false, message: "তালিকাটি পাওয়া যায়নি।" };

  revalidatePath(`/documents/${id.data}/details`);
  return { ok: true, message: "সংরক্ষিত হয়েছে" };
}

export async function removePosterAction(raw: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return { ok: false };
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false };
  const ok = await removePoster(userId, id.data, ip);
  if (ok) revalidatePath(`/documents/${id.data}/details`);
  return { ok };
}
