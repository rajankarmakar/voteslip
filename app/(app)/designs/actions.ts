"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { saveSlipDesign } from "@/lib/data/designs";
import { allow } from "@/lib/ratelimit";
import { slipDesignSchema } from "@/lib/validation/designs";

export type SaveDesignState = { ok: boolean; message: string } | null;

export async function saveDesignAction(_prev: SaveDesignState, formData: FormData): Promise<SaveDesignState> {
  const userId = await requireUser();
  const raw = Object.fromEntries(["layout", "candidateId", "formatId"].map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = slipDesignSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "তথ্য সঠিক নয়।" };

  const ip = await ipHash();
  if (!(await allow("designs", userId, ip))) {
    return { ok: false, message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  }
  if (!(await saveSlipDesign(userId, parsed.data, ip))) return { ok: false, message: "প্রার্থী বা ফরম্যাট পাওয়া যায়নি।" };

  revalidatePath("/designs");
  revalidatePath("/settings");
  return { ok: true, message: "এই ডিজাইন স্লিপ তৈরিতে ব্যবহার হবে" };
}
