"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { removeLogo, saveCompany } from "@/lib/data/company";
import { allow } from "@/lib/ratelimit";
import { companySchema } from "@/lib/validation/company";

export type SaveCompanyResult = { ok: boolean; message: string };

const FIELDS = ["name", "address", "mobile"] as const;

export async function saveCompanyAction(formData: FormData): Promise<SaveCompanyResult> {
  const userId = await requireUser();
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = companySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। মোবাইল নম্বর ০১ দিয়ে শুরু ১১ সংখ্যার হতে হবে।" };

  const ip = await ipHash();
  if (!(await allow("company", userId, ip))) return { ok: false, message: "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  await saveCompany(userId, parsed.data, ip);
  revalidatePath("/company");
  return { ok: true, message: "সংরক্ষিত হয়েছে" };
}

export async function removeLogoAction(): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const ok = await removeLogo(userId, await ipHash());
  revalidatePath("/company");
  return { ok };
}
