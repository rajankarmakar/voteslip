"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { deleteCandidate, saveCandidate } from "@/lib/data/candidates";
import { allow } from "@/lib/ratelimit";
import { candidateIdSchema, candidateSchema } from "@/lib/validation/candidates";

export type SaveCandidateResult = { ok: true; id: string } | { ok: false; message: string };

const FIELDS = ["id", "position", "name", "symbolName", "slogan", "electionDate"] as const;

export async function saveCandidateAction(formData: FormData): Promise<SaveCandidateResult> {
  const userId = await requireUser();

  // Only read known fields; .strict() then guards the object.
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = candidateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। পদ ও নাম দিতে হবে।" };

  const ip = await ipHash();
  if (!(await allow("candidates", userId, ip))) {
    return { ok: false, message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  }
  const id = await saveCandidate(userId, parsed.data, ip);
  if (!id) return { ok: false, message: "প্রার্থী পাওয়া যায়নি।" };

  revalidatePath("/candidates");
  return { ok: true, id };
}

export async function deleteCandidateAction(id: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const parsed = candidateIdSchema.safeParse(id);
  if (!parsed.success) return { ok: false };
  const ok = await deleteCandidate(userId, parsed.data, await ipHash());
  revalidatePath("/candidates");
  return { ok };
}
